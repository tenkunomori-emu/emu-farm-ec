import type { LoginTokens } from "./login";
import { currentLoginStatus } from "./login";
import { sessionIdOf } from "./login-cookie";
import { loginThrottleKey, toByteaHex } from "./login-throttle";
import {
  authWithSession,
  CODE_PATTERN,
  type Db,
  isAllowed,
  recordFailure,
  type SecondFactorDeps,
} from "./second-factor";
import { authenticatorNameOf, secondFactorNames } from "./second-factor-name";

// 2段階認証の手段の追加と削除(FR-226、FR-227、FR-228、FR-244、FR-250、FR-251。基本設計書の AUTH-024、AUTH-031)。
// ログインを終えた人が、手段の画面(SCR-028)で、2つ目以降の手段を登録し、不要になった手段を消す。
// 作りの決定は、議事録_2026_1202 の【2段階認証の手段の追加と削除の作り(Issue #249)】にある。
// - 追加: パスワードと今の手段のコードで確かめ直す → QR コードを出す → 新しい手段のコードを入れる。
//   確かめ直しのあと10分だけ、その画面で追加を受け付ける(データベースの account_reauthentication_valid)。
// - 削除: パスワードと、残す手段のコードを入れる1回の操作で行う。手段の行は、データベースの関数1つで消す
//   (account_remove_second_factor)。
// コードが合うと、Supabase の認証は新しいトークンを出し、前のリフレッシュトークンは使えなくなる。
// このため、コードが合ったあとの結果には、どれも tokens を入れる。画面の処理は、tokens があれば、結果によらず Cookie に書く。

// 確かめ直しの結果。tokens は、コードが合ったときだけある。
// failed: パスワードかコードが違う。画面には、どちらが違うかを分けずに示す。
// locked: パスワードかコードの間違いが続いたため、止めている(AUTH-026、AUTH-028)。
// rate_limited: Supabase の認証が、同じ送り元からの続けての求めを止めた。
// not_signed_in: この画面は、2段階認証を終えたログインの状態ではない。
// last_factor: 消す手段のほかに、確認済みの手段がない(FR-244)。
// not_found: 消す手段が、本人の確認済みの手段にない。
type ReauthenticationFailure = {
  status:
    | "failed"
    | "locked"
    | "rate_limited"
    | "not_signed_in"
    | "last_factor"
    | "not_found";
  tokens?: LoginTokens;
};

export type ReauthenticationResult =
  { status: "reauthenticated"; tokens: LoginTokens } | ReauthenticationFailure;

export type AdditionStartResult =
  | { status: "started"; factorId: string; qrCode: string; secret: string }
  | {
      // reauthentication_required: 確かめ直していない、または、確かめ直しから10分を過ぎた。
      // too_many: 登録できる手段の数の上限に届いた。
      status:
        | "reauthentication_required"
        | "not_signed_in"
        | "rate_limited"
        | "too_many";
    };

// 追加を終えた結果。tokens は、新しい手段のコードが合ったときだけある。
// added: 追加した。notificationIds の知らせ(IF-089)を、応答のあとに送る。
// rejected: 手段は登録されたが、この画面のログインの状態が消えていた(同じ時のパスワードの再設定など)。
//   知らせは記録したため、notificationIds を送る。
// restart: 登録を始めた手段が見つからない(ほかの画面でコードが合い、未確認の手段が消えた)。最初からやり直す。
//   コードの間違いとしては数えない。
export type AdditionFinishResult =
  | {
      status: "added" | "rejected";
      tokens: LoginTokens;
      notificationIds: string[];
    }
  | {
      status:
        | "invalid_code"
        | "locked"
        | "rate_limited"
        | "reauthentication_required"
        | "not_signed_in"
        | "restart";
    };

// 削除の結果。removed のときは、notificationIds の知らせ(IF-089)を、応答のあとに送る。
// rejected: コードは合ったが、データベースで消せなかった(同じ時にログインの状態が消えた、など)。
export type RemovalResult =
  | { status: "removed"; tokens: LoginTokens; notificationIds: string[] }
  | { status: "rejected"; tokens: LoginTokens }
  | ReauthenticationFailure;

// 手段の画面に示す、確認済みの手段。
// authenticatorName は、その手段が認証アプリの行に出している発行者の名前。日時を入れる前に登録した手段は null。
export type FactorSummary = {
  id: string;
  name: string;
  authenticatorName: string | null;
  createdAt: string;
};

// 手段の画面(SCR-028)の表示。additionAllowed は、この画面で確かめ直しから10分たっていないことを表す。
export type SecondFactorMethods = {
  accountKind: "member" | "admin";
  factors: FactorSummary[];
  additionAllowed: boolean;
};

type SignedInAccount = {
  sessionId: string;
  authUserId: string;
  email: string;
  emailKey: string;
  accountKind: "member" | "admin";
};

// 手段の画面の表示を返す。ログインを終えていない人と、確認済みの手段がない人(2段階認証が要らない会員)は、null を返す。
export async function getSecondFactorMethods(
  deps: SecondFactorDeps,
  accessToken: string,
): Promise<SecondFactorMethods | null> {
  const account = await findSignedIn(deps, accessToken);
  if (!account) {
    return null;
  }
  const factors = await listVerifiedFactors(deps, account.authUserId);
  if (factors.length === 0) {
    return null;
  }
  return {
    accountKind: account.accountKind,
    factors,
    additionAllowed: await isReauthenticationValid(deps, account),
  };
}

// 追加の前の確かめ直し(FR-251)。パスワードと今の手段のコードが合えば、この画面で10分だけ追加を受け付ける。
export async function reauthenticateForAddition(
  deps: SecondFactorDeps,
  tokens: LoginTokens,
  password: string,
  code: string,
): Promise<ReauthenticationResult> {
  const account = await findSignedIn(deps, tokens.accessToken);
  if (!account) {
    return { status: "not_signed_in" };
  }
  const result = await reauthenticate(deps, account, tokens, password, code);
  if (result.status !== "reauthenticated") {
    return result;
  }
  const { data: recorded, error } = await deps.db.rpc(
    "account_record_reauthentication",
    {
      p_session_id: account.sessionId,
      p_auth_user_id: account.authUserId,
      p_email_key: account.emailKey,
    },
  );
  if (error) {
    console.error("確かめ直しを記録できなかった", error);
    return { status: "not_signed_in", tokens: result.tokens };
  }
  return recorded ? result : { status: "not_signed_in", tokens: result.tokens };
}

// 追加を始める(SCR-028、SCR-004)。確かめ直しから10分の間だけ受け付ける。
// 前に始めて終えなかった手段(未確認の手段)は、消してから始める。登録できる手段の数に、未確認の手段も数えられるためである。
export async function startAddition(
  deps: SecondFactorDeps,
  tokens: LoginTokens,
): Promise<AdditionStartResult> {
  const account = await findSignedIn(deps, tokens.accessToken);
  if (!account) {
    return { status: "not_signed_in" };
  }
  if (!(await isReauthenticationValid(deps, account))) {
    return { status: "reauthentication_required" };
  }

  const auth = await authWithSession(deps, tokens);
  const { data: factors, error } = await auth.auth.mfa.listFactors();
  if (error) {
    throw error;
  }
  for (const factor of factors.all) {
    if (factor.status === "unverified") {
      const { error: unenrollError } = await auth.auth.mfa.unenroll({
        factorId: factor.id,
      });
      if (unenrollError) {
        throw unenrollError;
      }
    }
  }

  // 今の手段の名前と重ならない名前と、認証アプリの行に出る発行者の名前を作る。
  const usedNames = new Set(
    factors.all
      .filter((factor) => factor.status === "verified")
      .map((factor) => factor.friendly_name)
      .filter((name): name is string => typeof name === "string"),
  );
  const { friendlyName, issuer } = secondFactorNames(deps.now(), usedNames);

  const { data: enrolled, error: enrollError } = await auth.auth.mfa.enroll({
    factorType: "totp",
    friendlyName,
    issuer,
  });
  if (enrollError) {
    if (enrollError.status === 429) {
      return { status: "rate_limited" };
    }
    if (enrollError.code === "too_many_enrolled_mfa_factors") {
      return { status: "too_many" };
    }
    throw enrollError;
  }
  return {
    status: "started",
    factorId: enrolled.id,
    qrCode: enrolled.totp.qr_code,
    secret: enrolled.totp.secret,
  };
}

// 追加を終える(FR-226、FR-228)。認証アプリに出たコードで、始めた手段を確かめる。
export async function finishAddition(
  deps: SecondFactorDeps,
  tokens: LoginTokens,
  factorId: string,
  code: string,
): Promise<AdditionFinishResult> {
  const account = await findSignedIn(deps, tokens.accessToken);
  if (!account) {
    return { status: "not_signed_in" };
  }
  if (!(await isReauthenticationValid(deps, account))) {
    return { status: "reauthentication_required" };
  }
  if (!(await isAllowed(deps, account.emailKey))) {
    return { status: "locked" };
  }
  if (!CODE_PATTERN.test(code)) {
    return { status: "invalid_code" };
  }

  // 始めた手段が、この人の未確認の手段として残っているときだけ確かめる。確認済みの手段を渡されても、追加として扱わない。
  const auth = await authWithSession(deps, tokens);
  const { data: factors, error } = await auth.auth.mfa.listFactors();
  if (error) {
    throw error;
  }
  if (
    !factors.all.some((f) => f.id === factorId && f.status === "unverified")
  ) {
    return { status: "restart" };
  }

  const outcome = await challengeAndVerify(auth, factorId, code);
  if (outcome.status !== "verified") {
    if (outcome.status === "rate_limited") {
      return { status: "rate_limited" };
    }
    if (outcome.status === "not_found") {
      return { status: "restart" };
    }
    const failure = await recordFailure(deps, account.emailKey);
    return { status: failure.status === "locked" ? "locked" : "invalid_code" };
  }

  const { data, error: finishError } = await deps.db.rpc(
    "account_finish_second_factor_addition",
    { p_session_id: account.sessionId, p_auth_user_id: account.authUserId },
  );
  if (finishError) {
    // 手段は確認済みになっている。登録の知らせは、次に2段階目を終えたときか、次の追加のときに記録する。
    console.error("手段の追加を記録できなかった", finishError);
    return { status: "rejected", tokens: outcome.tokens, notificationIds: [] };
  }
  return {
    status: data.status === "completed" ? "added" : "rejected",
    tokens: outcome.tokens,
    notificationIds: data.notification_ids ?? [],
  };
}

// 本人が手段を1つ消す(FR-244、FR-250、FR-251)。パスワードと、残す手段のコードで確かめてから、
// データベースの関数1つ(account_remove_second_factor)で、手段の行と、この画面を除くログインの状態を消し、
// 削除の知らせ(IF-089)を記録する。
export async function removeFactor(
  deps: SecondFactorDeps,
  tokens: LoginTokens,
  factorId: string,
  password: string,
  code: string,
): Promise<RemovalResult> {
  const account = await findSignedIn(deps, tokens.accessToken);
  if (!account) {
    return { status: "not_signed_in" };
  }
  const result = await reauthenticate(
    deps,
    account,
    tokens,
    password,
    code,
    factorId,
  );
  if (result.status !== "reauthenticated") {
    return result;
  }
  if (sessionIdOf(result.tokens.accessToken) !== account.sessionId) {
    throw new Error(
      "確かめ直しのあとに、ログインの状態の ID が変わりました。記録したログインの状態と結び付けられません",
    );
  }

  const { data, error } = await deps.db.rpc("account_remove_second_factor", {
    p_session_id: account.sessionId,
    p_auth_user_id: account.authUserId,
    p_factor_id: factorId,
    p_email_key: account.emailKey,
  });
  if (error) {
    console.error("手段を消せなかった", error);
    return { status: "rejected", tokens: result.tokens };
  }
  switch (data.status) {
    case "removed":
      return {
        status: "removed",
        tokens: result.tokens,
        notificationIds: data.notification_ids ?? [],
      };
    case "last_factor":
    case "not_found":
      return { status: data.status, tokens: result.tokens };
    default:
      return { status: "rejected", tokens: result.tokens };
  }
}

// パスワードと2段階目のコードで、本人を確かめ直す(FR-251)。
// excludeFactorId を渡したとき(削除)は、その手段を除いた、残す手段にだけコードを送る。
// パスワードは、別の Supabase の認証のクライアントでログインして確かめ、できたログインの状態は、その場で終わらせる。
// パスワードが違うときは、コードを Supabase の認証に送らない。間違いは、AUTH-026 と AUTH-028 で数える。
async function reauthenticate(
  deps: SecondFactorDeps,
  account: SignedInAccount,
  tokens: LoginTokens,
  password: string,
  code: string,
  excludeFactorId?: string,
): Promise<ReauthenticationResult> {
  const factors = await listVerifiedFactors(deps, account.authUserId);
  if (excludeFactorId !== undefined) {
    if (!factors.some((f) => f.id === excludeFactorId)) {
      return { status: "not_found" };
    }
    if (factors.length < 2) {
      return { status: "last_factor" };
    }
  }
  const candidates = factors
    .filter((f) => f.id !== excludeFactorId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const { data: passwordAllowed, error: allowedError } = await deps.db.rpc(
    "account_login_allowed",
    { p_email_key: account.emailKey },
  );
  if (allowedError) {
    throw allowedError;
  }
  if (!passwordAllowed || !(await isAllowed(deps, account.emailKey))) {
    return { status: "locked" };
  }
  if (!CODE_PATTERN.test(code)) {
    return { status: "failed" };
  }

  const passwordCheck = await checkPassword(deps, account, password);
  if (passwordCheck !== "ok") {
    return { status: passwordCheck };
  }

  const auth = await authWithSession(deps, tokens);
  for (const factor of candidates) {
    const outcome = await challengeAndVerify(auth, factor.id, code);
    if (outcome.status === "verified") {
      return { status: "reauthenticated", tokens: outcome.tokens };
    }
    if (outcome.status === "rate_limited") {
      return { status: "rate_limited" };
    }
  }
  const failure = await recordFailure(deps, account.emailKey);
  return { status: failure.status === "locked" ? "locked" : "failed" };
}

// パスワードを確かめる。ok のときは、パスワードの間違いの数を0に戻す(AUTH-026)。
async function checkPassword(
  deps: SecondFactorDeps,
  account: SignedInAccount,
  password: string,
): Promise<"ok" | "failed" | "rate_limited"> {
  const auth = deps.createAuthClient();
  const { data, error } = await auth.auth.signInWithPassword({
    email: account.email,
    password,
  });
  if (error) {
    if (error.status === 429) {
      return "rate_limited";
    }
    // 400: パスワードが違う(invalid_credentials)。
    if (error.status === 400) {
      const { error: failureError } = await deps.db.rpc(
        "account_record_login_failure",
        { p_email_key: account.emailKey },
      );
      if (failureError) {
        throw failureError;
      }
      return "failed";
    }
    throw error;
  }

  // 確かめるためにできたログインの状態は、記録せず(AUTH-029)、その場で終わらせる。
  // 終わらせられなくても、記録にないログインの状態は受け付けない(AUTH-030)。
  const { error: signOutError } = await auth.auth.admin.signOut(
    data.session.access_token,
    "local",
  );
  if (signOutError) {
    console.error(
      "確かめ直しのログインの状態を終わらせられなかった",
      signOutError,
    );
  }
  if (data.user.id !== account.authUserId) {
    throw new Error("確かめ直しで、別のアカウントにログインしました");
  }

  // 2段階認証が要る人の、再設定のあとの印は残る(account_record_login_success。AUTH-027)。
  const { error: successError } = await deps.db.rpc(
    "account_record_login_success",
    { p_email_key: account.emailKey, p_auth_user_id: account.authUserId },
  );
  if (successError) {
    console.error("ログインの制限の記録を戻せなかった", successError);
  }
  return "ok";
}

// この画面が、2段階認証を終えたログインの状態なら、その人を返す。
async function findSignedIn(
  deps: SecondFactorDeps,
  accessToken: string,
): Promise<SignedInAccount | null> {
  const loginStatus = await currentLoginStatus(deps, accessToken);
  if (loginStatus?.status !== "signed_in") {
    return null;
  }
  const sessionId = sessionIdOf(accessToken);
  if (!sessionId) {
    return null;
  }
  // アクセストークンの署名は、上の確かめで、データベースの口が確かめている。
  const { data, error } = await deps.db.auth.getUser(accessToken);
  if (error) {
    if (error.status === 401 || error.status === 403) {
      return null;
    }
    throw error;
  }
  const email = data.user.email;
  if (!email) {
    return null;
  }
  return {
    sessionId,
    authUserId: data.user.id,
    email,
    emailKey: toByteaHex(
      loginThrottleKey(deps.linkTokenSecret, email.toLowerCase()),
    ),
    accountKind: loginStatus.accountKind,
  };
}

// 本人の確認済みの手段を、登録の古い順に返す。管理用の操作で読む(AUTH-041。扱うのは、その人のログインの状態が指すアカウント)。
async function listVerifiedFactors(
  deps: SecondFactorDeps,
  authUserId: string,
): Promise<FactorSummary[]> {
  const { data, error } = await deps
    .createAuthClient()
    .auth.admin.mfa.listFactors({ userId: authUserId });
  if (error) {
    throw error;
  }
  return data.factors
    .filter((f) => f.factor_type === "totp" && f.status === "verified")
    .map((f) => ({
      id: f.id,
      name: f.friendly_name ?? "認証アプリ",
      authenticatorName: authenticatorNameOf(f.friendly_name ?? null),
      createdAt: f.created_at,
    }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

async function isReauthenticationValid(
  deps: SecondFactorDeps,
  account: SignedInAccount,
): Promise<boolean> {
  const { data, error } = await deps.db.rpc("account_reauthentication_valid", {
    p_session_id: account.sessionId,
    p_auth_user_id: account.authUserId,
  });
  if (error) {
    throw error;
  }
  return data;
}

type VerifyOutcome =
  | { status: "verified"; tokens: LoginTokens }
  | { status: "invalid_code" | "rate_limited" | "not_found" };

// 1つの手段で、コードを確かめる。手段が見つからないとき(ほかの画面でのコードの確認で、未確認の手段が消えた)は、
// not_found を返し、コードの間違いとしては数えない。
async function challengeAndVerify(
  auth: Db,
  factorId: string,
  code: string,
): Promise<VerifyOutcome> {
  const { data, error } = await auth.auth.mfa.challengeAndVerify({
    factorId,
    code,
  });
  if (error) {
    if (error.status === 429) {
      return { status: "rate_limited" };
    }
    if (error.code === "mfa_factor_not_found") {
      return { status: "not_found" };
    }
    if (
      error.code === "mfa_verification_failed" ||
      error.code === "mfa_challenge_expired"
    ) {
      return { status: "invalid_code" };
    }
    throw error;
  }
  return {
    status: "verified",
    tokens: {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
    },
  };
}
