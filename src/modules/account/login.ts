import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

import { createLinkToken, hashLinkToken } from "./link-token";
import { sessionIdOf } from "./login-cookie";
import {
  hashResetMarker,
  isResetMarker,
  loginThrottleKey,
  toByteaHex,
} from "./login-throttle";

// ログイン、ログインの状態の更新、求めのたびの確かめ、ログアウト(FR-145、FR-161。基本設計書の AUTH-029〜AUTH-031)。
// Supabase の認証は、秘密の鍵で、利用者の IP アドレスを付けて呼ぶ(AUTH-001)。
// ログインの状態の記録は、ログインのときは管理用の鍵で(AUTH-041)、そのあとは、その人のログインの状態で(AUTH-040)扱う。

type Db = SupabaseClient<Database>;

export type LoginDeps = {
  // 求めごとに、新しい Supabase の認証のクライアントを作る(src/lib/supabase/auth.ts)。
  createAuthClient: () => Db;
  // 管理用の鍵のクライアント。ログインの状態を記録するときだけ使う。
  db: Db;
  // その人のアクセストークンで、データベースを呼ぶクライアントを作る(src/lib/supabase/user.ts)。
  createUserClient: (accessToken: string) => Db;
  // ログインの制限の記録の鍵と、手段を登録するためのリンクの値を作る秘密の値(login-throttle.ts、link-token.ts)。
  linkTokenSecret: string;
  now: () => Date;
  newId: () => string;
};

// 手段を登録するためのリンクの期限(AUTH-016、NFR-002)。
const ENROLLMENT_LINK_LIFETIME_MS = 60 * 60 * 1000;

export type LoginTokens = { accessToken: string; refreshToken: string };

// ログインの入口。会員の入口(SCR-024)と、管理者の入口(SCR-044)がある(AUTH-006〜AUTH-008)。
export type LoginEntrance = "member" | "admin";

// resetMarker は、パスワードの再設定を終えたブラウザが持つ印である(AUTH-027)。ないときは、null。
// fromEnrollmentLink は、手段を登録するためのリンクを開いた画面(SCR-028)で、パスワードを入れたときに true にする。
// そのときは、新しいリンクを送らない。送ると、開いたリンクが使えなくなるためである(FR-248、FR-249)。
export type LoginInput = {
  email: string;
  password: string;
  resetMarker?: string | null;
  fromEnrollmentLink?: boolean;
};

// パスワードを確かめたあとの2段階目(AUTH-013、AUTH-023、FR-236)。
// none: 2段階認証が要らない。ログインを終えた。
// verify: 確認済みの手段がある。2段階認証の確認(SCR-025)でコードを入れる。
// enroll: 確認済みの手段がない。手段を登録するためのリンク(FR-247)を開いた画面で、手段を登録する。
export type SecondFactorStep = "none" | "verify" | "enroll";

// 手段を登録するためのリンクのメール(IF-088)。
// sent: リンクを記録した。notificationId の知らせを、入口が、応答のあとに送る。
// not_sent: リンクを開いた画面でパスワードを入れたため、送らない(FR-248)。
// failed: リンクを記録できなかった。ログインの途中は残る。パスワードを入れ直せば、新しいリンクを送る。
export type EnrollmentLink =
  | { status: "sent"; notificationId: string }
  | { status: "not_sent" | "failed" };

// failed: メールアドレスかパスワードが違う。または、ログインを受け付けないアカウントである。
// 画面には、どちらも同じ表示を出す(AUTH-012)。
// rate_limited: Supabase の認証が、同じ送り元からの続けてのログインを止めた。
// locked: そのメールアドレスで、パスワードの間違いが続いたため、ログインを止めている(AUTH-026)。
// アカウントがないメールアドレスでも同じに止めるため、登録されているかは分からない。
// resetMarkerUsed: 再設定のあとの印を使えなくしたか。true のときだけ、入口は印の Cookie を消す。
// 2段階認証が要る人は、パスワードが合っただけではログインを終えていないため、印を残す(AUTH-027)。
// secondFactor と enrollmentLink は、パスワードを確かめたあとの2段階目である。enrollmentLink は、enroll のときだけある。
export type LoginResult =
  | {
      status: "logged_in";
      tokens: LoginTokens;
      resetMarkerUsed: boolean;
      secondFactor: SecondFactorStep;
      enrollmentLink?: EnrollmentLink;
    }
  | { status: "failed" }
  | { status: "rate_limited" }
  | { status: "locked" };

// メールアドレスとパスワードでログインする(FR-145、FR-146、AUTH-006〜AUTH-008)。
// パスワードを確かめたあと、入口に合うアカウントのときだけ、ログインの状態を記録する(AUTH-029)。
// 会員の入口では、会員を指していて、退会していないアカウント。管理者の入口では、管理者を指していて、外されていないアカウント。
// 2段階認証が要る人のログインの状態は、2段階目を終えるまで、ログインの途中である(AUTH-023)。
// 要るかは、記録したログインの状態を、データベースの1か所(account_current_login_status)で確かめて決める。
// 確認済みの手段がない人には、手段を登録するためのリンクを記録する(FR-248)。
// 入口に合わないアカウント、確認を待っている申し込み、退会した会員、外したスタッフは、Supabase の認証のログインの状態も終わらせ、
// パスワードの間違いと同じ結果を返す(AUTH-011、AUTH-012、AUTH-019、FR-161)。
// パスワードの間違いは、入れられたメールアドレスごとに数え、10回続いたら、30分止める(AUTH-026)。
// 再設定を終えたブラウザの印があれば、止めている間も受け付ける(AUTH-027)。メールアドレスは、正規化してから渡す。
export async function logIn(
  deps: LoginDeps,
  input: LoginInput,
  entrance: LoginEntrance = "member",
): Promise<LoginResult> {
  const emailKey = toByteaHex(
    loginThrottleKey(deps.linkTokenSecret, input.email),
  );
  const { data: allowed, error: allowedError } = await deps.db.rpc(
    "account_login_allowed",
    {
      p_email_key: emailKey,
      p_marker_hash: isResetMarker(input.resetMarker)
        ? toByteaHex(hashResetMarker(input.resetMarker))
        : undefined,
    },
  );
  if (allowedError) {
    throw allowedError;
  }
  if (!allowed) {
    return { status: "locked" };
  }

  const auth = deps.createAuthClient();
  const { data, error } = await auth.auth.signInWithPassword({
    email: input.email,
    password: input.password,
  });
  if (error) {
    if (error.status === 429) {
      return { status: "rate_limited" };
    }
    // 400: メールアドレスかパスワードが違う(invalid_credentials)。
    if (error.status === 400) {
      const { error: failureError } = await deps.db.rpc(
        "account_record_login_failure",
        { p_email_key: emailKey },
      );
      if (failureError) {
        throw failureError;
      }
      return { status: "failed" };
    }
    throw error;
  }

  const { session, user } = data;
  const sessionId = sessionIdOf(session.access_token);
  if (!sessionId) {
    await endAuthSession(auth, session.access_token);
    throw new Error(
      "Supabase の認証のアクセストークンに、session_id がありません",
    );
  }

  const { data: recorded, error: recordError } = await deps.db.rpc(
    entrance === "admin"
      ? "account_record_admin_login"
      : "account_record_login",
    { p_session_id: sessionId, p_auth_user_id: user.id },
  );
  if (recordError || recorded !== "recorded") {
    // 記録しなかったログインの状態は、Supabase の認証の側でも終わらせる。
    // 終わらせられなくても、記録にないログインの状態は、受け付けない(AUTH-030)。
    await endAuthSession(auth, session.access_token);
    if (recordError) {
      throw recordError;
    }
    return { status: "failed" };
  }

  // 数を0に戻し、ログインを終えた人の、再設定のあとの印を使えなくする(AUTH-026、AUTH-027)。
  // 戻せなくても、ログインは成り立つ。次の間違いから、30分たっていれば1回目として数える。
  // 印は、データベースに残っているため、Cookie も消さない。
  const { data: resetMarkerUsed, error: successError } = await deps.db.rpc(
    "account_record_login_success",
    { p_email_key: emailKey, p_auth_user_id: user.id },
  );
  if (successError) {
    console.error("ログインの制限の記録を戻せなかった", successError);
  }

  const tokens = {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
  };
  const loginStatus = await currentLoginStatus(deps, session.access_token);
  if (!loginStatus) {
    // 記録した直後のログインの状態を受け付けないのは、同じ時に退会やスタッフを外す書き込みが進んだときである。
    await endAuthSession(auth, session.access_token);
    return { status: "failed" };
  }
  const resetMarkerWasUsed = !successError && resetMarkerUsed === true;
  if (loginStatus.status === "signed_in") {
    return {
      status: "logged_in",
      resetMarkerUsed: resetMarkerWasUsed,
      tokens,
      secondFactor: "none",
    };
  }

  const { data: factorCount, error: countError } = await deps.db.rpc(
    "account_verified_factor_count",
    { p_auth_user_id: user.id },
  );
  if (countError) {
    throw countError;
  }
  if (factorCount > 0) {
    return {
      status: "logged_in",
      resetMarkerUsed: resetMarkerWasUsed,
      tokens,
      secondFactor: "verify",
    };
  }
  return {
    status: "logged_in",
    resetMarkerUsed: resetMarkerWasUsed,
    tokens,
    secondFactor: "enroll",
    enrollmentLink: input.fromEnrollmentLink
      ? { status: "not_sent" }
      : await recordEnrollmentLink(deps, sessionId, user.id),
  };
}

// 手段を登録するためのリンクと、その知らせ(IF-088)を記録する(FR-248、FR-249)。
// 記録できなくても、ログインの途中は残す。パスワードを入れ直せば、もう一度記録する。
async function recordEnrollmentLink(
  deps: LoginDeps,
  sessionId: string,
  authUserId: string,
): Promise<EnrollmentLink> {
  const linkId = deps.newId();
  const notificationId = deps.newId();
  const { data: recorded, error } = await deps.db.rpc(
    "account_record_second_factor_link",
    {
      p_session_id: sessionId,
      p_auth_user_id: authUserId,
      p_link_id: linkId,
      p_token_hash: toByteaHex(
        hashLinkToken(createLinkToken(deps.linkTokenSecret, linkId)),
      ),
      p_expires_at: new Date(
        deps.now().getTime() + ENROLLMENT_LINK_LIFETIME_MS,
      ).toISOString(),
      p_notification_id: notificationId,
    },
  );
  if (error) {
    console.error("手段を登録するためのリンクを記録できなかった", error);
    return { status: "failed" };
  }
  return recorded ? { status: "sent", notificationId } : { status: "failed" };
}

// アクセストークンの更新の結果(基本設計書の AUTH-047)。
// refreshed: 新しいトークンを返す。ログインの状態の ID は変わらない。
// invalid: Supabase の認証が、リフレッシュトークンか、そのログインの状態が使えないと答えた(ログアウトしたあと、
//   ログインの状態を終わらせたあと)。Cookie を消す。
// unavailable: そのほかで更新できなかった(Supabase の認証に届かない、同じ送り元からの更新が多すぎる、Supabase の認証が
//   エラーを返す、使えないと答えたかを判断できない)。Cookie は消さず、次の求めで、もう一度試す。
export type RefreshResult =
  | { status: "refreshed"; tokens: LoginTokens }
  | { status: "invalid" }
  | { status: "unavailable" };

// Supabase の認証が、リフレッシュトークンか、そのログインの状態が使えないと答えたときのエラーコード。
// HTTP のステータスコードでは判断しない。ステータスコードは変わることがあり、Supabase が、エラーコードで判断するよう
// 勧めているためである(Supabase の公式ページ「Error Codes」)。
// 同じ時の更新(conflict)は、入れない。ログインの状態は続いており、次の求めで更新できる。
const INVALID_REFRESH_ERROR_CODES: ReadonlySet<string> = new Set([
  // ローカルの Supabase で、実際に返ることを確かめた値(login.test.ts)。
  // refresh_token_not_found: Supabase の認証にないリフレッシュトークン。ログアウトしたあとも、これが返る。
  "refresh_token_not_found",
  // refresh_token_already_used: 更新で置き換わった古いリフレッシュトークンを、使える間が過ぎてから使った。
  "refresh_token_already_used",
  // validation_failed: リフレッシュトークンの形が正しくない。更新の求めで送る値は、リフレッシュトークンだけである。
  "validation_failed",
  // ローカルの Supabase では起こせないため、公式の一覧の意味から入れた値。
  // session_not_found: ログインの状態がもうない。session_expired: ログインの状態の期限が切れた。
  "session_not_found",
  "session_expired",
]);

// アクセストークンを更新する(proxy が、期限が近いときに呼ぶ)。
// ログインの状態を受け付けるかは、更新では決めない。決めるのは、求めのたびの確かめである(AUTH-030)。
export async function refreshLogin(
  deps: Pick<LoginDeps, "createAuthClient">,
  refreshToken: string,
): Promise<RefreshResult> {
  const auth = deps.createAuthClient();
  const { data, error } = await auth.auth.refreshSession({
    refresh_token: refreshToken,
  });
  if (error) {
    if (
      error.code !== undefined &&
      INVALID_REFRESH_ERROR_CODES.has(error.code)
    ) {
      return { status: "invalid" };
    }
    console.error("ログインの状態の更新に失敗した", error);
    return { status: "unavailable" };
  }
  if (!data.session) {
    // 使えないと答えたかを、判断できない。Cookie は残す。
    console.error(
      "ログインの状態の更新で、エラーも新しいトークンも返らなかった",
    );
    return { status: "unavailable" };
  }
  return {
    status: "refreshed",
    tokens: {
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
    },
  };
}

// 求めのたびの確かめ(AUTH-030)。ログインしている会員の id を返す。受け付けないときは、null を返す。
// その人のログインの状態でデータベースを呼ぶ。アクセストークンの署名と期限は、データベースの口が確かめる。
export async function currentMemberId(
  deps: Pick<LoginDeps, "createUserClient">,
  accessToken: string,
): Promise<string | null> {
  const { data, error, status } = await deps
    .createUserClient(accessToken)
    .rpc("account_current_member_id");
  if (error) {
    // 401: アクセストークンの署名か期限が正しくない。ログインしていない人として扱う。
    if (status === 401) {
      return null;
    }
    throw error;
  }
  return data ?? null;
}

// この画面のログインの状態(account_current_login_status)。
// status: signed_in(ログインを終えた)、second_factor_required(ログインの途中で、パスワードを確かめてから1時間たっていない。AUTH-023)。
// accountKind: member か admin。
// null: どちらでもない(ログインしていない、1時間を過ぎたログインの途中、退会した会員、外されたスタッフ)。
export type LoginStatus = {
  status: "signed_in" | "second_factor_required";
  accountKind: AccountKind;
};
export type AccountKind = "member" | "admin";

// 求めのたびの確かめ(AUTH-030)を通った、ログインを終えた会員の id と、その人のアクセストークン。
// ほかのモジュールは、このトークンでデータベースを呼び、行ごとの決まりでも守る(AUTH-040)。
// 会員の id は、アプリの側で読む行を絞るために使う(AUTH-039)。
export type LoggedInMember = { memberId: string; accessToken: string };

// 会員と管理者の画面、2段階認証の確認(SCR-025)と手段の画面(SCR-028)の行き先を決めるために、
// 求めのたびに確かめる(AUTH-013、AUTH-030)。「ログインを終えた」の条件は、データベースの1か所で決める。
export async function currentLoginStatus(
  deps: Pick<LoginDeps, "createUserClient">,
  accessToken: string,
): Promise<LoginStatus | null> {
  const { data, error, status } = await deps
    .createUserClient(accessToken)
    .rpc("account_current_login_status");
  if (error) {
    if (status === 401) {
      return null;
    }
    throw error;
  }
  // 行がないときは、項目がすべて null の行になる。
  if (!data || data.status === null) {
    return null;
  }
  if (
    (data.status !== "signed_in" && data.status !== "second_factor_required") ||
    (data.account_kind !== "member" && data.account_kind !== "admin")
  ) {
    throw new Error(
      `ログインの状態が分かりません: ${data.status} ${data.account_kind}`,
    );
  }
  return { status: data.status, accountKind: data.account_kind };
}

// ログアウト(AUTH-031 の表の「ログアウト」)。操作をした画面のログインの状態だけを終わらせる。
// 先に、ログインの状態の記録を消す。そのあとの Supabase の認証のログアウトが失敗しても、
// 記録にないログインの状態は受け付けないため(AUTH-030)、このトークンでは、もう使えない。
// どちらが失敗しても、呼んだ側は Cookie を消す(本人がログアウトを選んだため)。
export async function logOut(
  deps: Pick<LoginDeps, "createAuthClient" | "createUserClient">,
  accessToken: string,
): Promise<void> {
  const { error } = await deps
    .createUserClient(accessToken)
    .rpc("account_end_current_login");
  if (error) {
    console.error("ログインの状態の記録を消せなかった", error);
  }
  await endAuthSession(deps.createAuthClient(), accessToken);
}

// Supabase の認証のログインの状態を、その画面のものだけ終わらせる(scope は local)。
async function endAuthSession(auth: Db, accessToken: string): Promise<void> {
  const { error } = await auth.auth.admin.signOut(accessToken, "local");
  if (error) {
    console.error(
      "Supabase の認証のログインの状態を終わらせられなかった",
      error,
    );
  }
}
