import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

import { hashLinkToken } from "./link-token";
import { currentLoginStatus, type LoginTokens } from "./login";
import { authUserIdOf, sessionIdOf } from "./login-cookie";
import { loginThrottleKey, toByteaHex } from "./login-throttle";

// 2段階認証(FR-147、FR-236、FR-247。基本設計書の AUTH-022〜AUTH-030)。
// ログインの途中(AUTH-023)の人の、2段階目の確認(SCR-025)と、確認済みの手段がない人の最初の登録(SCR-028)を行う。
// 手段は、Supabase の認証が持つ(SYS-014)。Supabase の認証は、その人のログインの途中のトークンで呼ぶ(AUTH-001)。
// コードが合うと、Supabase の認証は、同じログインの状態を aal2 にし、新しいトークンを返す。
// そのあと、2段階目を終えたことを、データベースの1つの書き込み(account_complete_second_factor)で記録する。
// 作りの決定は、議事録_2026_1202 の【2段階認証の作り(Issue #248)】にある。

export type Db = SupabaseClient<Database>;

export type SecondFactorDeps = {
  // 求めごとに、新しい Supabase の認証のクライアントを作る(src/lib/supabase/auth.ts)。
  createAuthClient: () => Db;
  // 管理用の鍵のクライアント(AUTH-041)。
  db: Db;
  // その人のアクセストークンで、データベースを呼ぶクライアントを作る(src/lib/supabase/user.ts)。
  createUserClient: (accessToken: string) => Db;
  linkTokenSecret: string;
  now: () => Date;
};

// 認証アプリのコードは、6桁の数字である(AUTH-022)。形の違う値は、Supabase の認証に送らず、間違いとして数えない。
export const CODE_PATTERN = /^\d{6}$/;

// リンクの値は、HMAC-SHA256 を base64url で表した43文字である(link-token.ts)。
const LINK_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

// コードを確かめた結果。
// verified: 2段階目を終えた。新しいトークンを Cookie に入れ、notificationIds の知らせ(IF-089)を、応答のあとに送る。
//   resetMarkerUsed は、再設定のあとの印を使えなくしたことを表し、入口は印の Cookie を消す(AUTH-027)。
// invalid_code: コードが違う。形の違うコードも含む。
// locked: コードの間違いが続いたため、止めている(AUTH-028)。
// rate_limited: Supabase の認証が、同じ送り元からの続けての確認を止めた。間違いとしては数えない。
// not_pending: ログインの途中ではない(ログインしていない、1時間を過ぎた、2段階目を終えた)。
// no_factor: 確認済みの手段がない。手段の登録に進む。
// link_unusable: 手段の登録で、リンクが使えない(期限を過ぎた、使った、別のアカウントのもの)。
// rejected: Supabase の認証ではコードが合ったが、データベースで2段階目を終えられなかった
//   (同じ時に、パスワードの再設定などでログインの状態が終わった)。ログインからやり直す。
export type SecondFactorResult =
  | {
      status: "verified";
      tokens: LoginTokens;
      accountKind: "member" | "admin";
      notificationIds: string[];
      resetMarkerUsed: true;
    }
  | {
      status:
        | "invalid_code"
        | "locked"
        | "rate_limited"
        | "not_pending"
        | "no_factor"
        | "link_unusable"
        | "rejected";
    };

// 手段の登録を始めた結果。started のときは、認証アプリに読ませる QR コード(SVG の data URL)と、
// 読めないときに手で入れる文字を返す(SCR-004)。
export type EnrollmentStartResult =
  | { status: "started"; factorId: string; qrCode: string; secret: string }
  | {
      status: "locked" | "rate_limited" | "not_pending" | "link_unusable";
    };

// 確認済みの手段がある人の、2段階目の確認(SCR-025、FR-147)。
// 手段が複数あるときは、新しい手段から順に確かめ、どれかで合えばよい(FR-226)。
export async function verifySecondFactor(
  deps: SecondFactorDeps,
  tokens: LoginTokens,
  code: string,
): Promise<SecondFactorResult> {
  const pending = await findPending(deps, tokens);
  if (!pending) {
    return { status: "not_pending" };
  }
  if (!(await isAllowed(deps, pending.emailKey))) {
    return { status: "locked" };
  }
  if (!CODE_PATTERN.test(code)) {
    return { status: "invalid_code" };
  }

  const auth = await authWithSession(deps, tokens);
  const { data: factors, error } = await auth.auth.mfa.listFactors();
  if (error) {
    throw error;
  }
  // totp は、確認済みの手段だけである。
  const verified = [...factors.totp].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
  if (verified.length === 0) {
    return { status: "no_factor" };
  }

  for (const factor of verified) {
    const outcome = await challengeAndVerify(auth, factor.id, code);
    if (outcome.status === "verified") {
      return complete(deps, pending, outcome.tokens, null);
    }
    if (outcome.status === "rate_limited") {
      return { status: "rate_limited" };
    }
  }
  return recordFailure(deps, pending.emailKey);
}

// 確認済みの手段がない人の、最初の手段の登録を始める(SCR-028、FR-247)。
// 開いたページでボタンを押したときに呼ぶ。リンクを開いただけでは、呼ばない(AUTH-017)。
// この画面のログインの途中と、使えるリンクの両方がそろい、同じアカウントを指すときだけ受け付ける。
// 前に始めて終えなかった手段(未確認の手段)は、消してから始める。登録できる手段の数に、未確認の手段も数えられるためである。
export async function startEnrollment(
  deps: SecondFactorDeps,
  tokens: LoginTokens,
  linkToken: string,
): Promise<EnrollmentStartResult> {
  const pending = await findPendingWithLink(deps, tokens, linkToken);
  if (pending.status !== "ok") {
    return { status: pending.status };
  }
  if (!(await isAllowed(deps, pending.emailKey))) {
    return { status: "locked" };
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

  const { data: enrolled, error: enrollError } = await auth.auth.mfa.enroll({
    factorType: "totp",
    // 同じ人の手段で、名前が重なると、登録は誤りになる。日時を入れて、重ならないようにする。
    friendlyName: `認証アプリ ${formatJst(deps.now())}`,
  });
  if (enrollError) {
    if (enrollError.status === 429) {
      return { status: "rate_limited" };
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

// 最初の手段の登録を終える(SCR-028、FR-247)。認証アプリに出たコードで、始めた手段を確かめる。
// 合えば、2段階目を終え、リンクを使ったことにする。ログインを終える。
export async function finishEnrollment(
  deps: SecondFactorDeps,
  tokens: LoginTokens,
  linkToken: string,
  factorId: string,
  code: string,
): Promise<SecondFactorResult> {
  const pending = await findPendingWithLink(deps, tokens, linkToken);
  if (pending.status !== "ok") {
    return { status: pending.status };
  }
  if (!(await isAllowed(deps, pending.emailKey))) {
    return { status: "locked" };
  }
  if (!CODE_PATTERN.test(code)) {
    return { status: "invalid_code" };
  }

  const auth = await authWithSession(deps, tokens);
  const outcome = await challengeAndVerify(auth, factorId, code);
  if (outcome.status === "verified") {
    return complete(deps, pending, outcome.tokens, linkToken);
  }
  if (outcome.status === "rate_limited") {
    return { status: "rate_limited" };
  }
  return recordFailure(deps, pending.emailKey);
}

// usable: 使える。accountKind は、リンクが指すアカウントの種類である。
// unusable: 期限を過ぎた、使った、使えなくした、すでに確認済みの手段がある、ない。
export type EnrollmentLinkCheck =
  | { status: "usable"; authUserId: string; accountKind: "member" | "admin" }
  | { status: "unusable" };

// 手段を登録するためのリンクを確かめる(SCR-028 を開いたとき)。リンクを使ったことにはしない(AUTH-017)。
export async function checkEnrollmentLink(
  deps: Pick<SecondFactorDeps, "db">,
  linkToken: string,
): Promise<EnrollmentLinkCheck> {
  if (!LINK_TOKEN_PATTERN.test(linkToken)) {
    return { status: "unusable" };
  }
  const { data: link, error } = await deps.db.rpc(
    "account_check_second_factor_link",
    { p_token_hash: toByteaHex(hashLinkToken(linkToken)) },
  );
  if (error) {
    throw error;
  }
  if (link.status !== "usable" || !link.auth_user_id) {
    return { status: "unusable" };
  }
  const { data: kind, error: kindError } = await deps.db.rpc(
    "account_active_account_kind",
    { p_auth_user_id: link.auth_user_id },
  );
  if (kindError) {
    throw kindError;
  }
  if (kind !== "member" && kind !== "admin") {
    return { status: "unusable" };
  }
  return {
    status: "usable",
    authUserId: link.auth_user_id,
    accountKind: kind,
  };
}

// ログインの途中の人の、2段階目の段階。2段階認証の確認(SCR-025)の表示を決める。
// needsEnrollment は、確認済みの手段がなく、手段を登録するためのリンク(FR-247)から登録する人である。
export type PendingSecondFactor = {
  accountKind: "member" | "admin";
  needsEnrollment: boolean;
};

// この画面のログインの途中の段階を返す。ログインの途中でないときは、null を返す。
export async function getPendingSecondFactor(
  deps: Pick<SecondFactorDeps, "db" | "createUserClient">,
  accessToken: string,
): Promise<PendingSecondFactor | null> {
  const loginStatus = await currentLoginStatus(deps, accessToken);
  if (loginStatus?.status !== "second_factor_required") {
    return null;
  }
  // アクセストークンの署名は、上の確かめで、データベースの口が確かめている。
  const authUserId = authUserIdOf(accessToken);
  if (!authUserId) {
    return null;
  }
  const { data: count, error } = await deps.db.rpc(
    "account_verified_factor_count",
    { p_auth_user_id: authUserId },
  );
  if (error) {
    throw error;
  }
  return { accountKind: loginStatus.accountKind, needsEnrollment: count === 0 };
}

type Pending = {
  sessionId: string;
  authUserId: string;
  emailKey: string;
  accountKind: "member" | "admin";
};

// この画面のログインの途中を確かめ、その人を返す。ログインの途中でないときは、null を返す。
async function findPending(
  deps: SecondFactorDeps,
  tokens: LoginTokens,
): Promise<Pending | null> {
  const loginStatus = await currentLoginStatus(deps, tokens.accessToken);
  if (loginStatus?.status !== "second_factor_required") {
    return null;
  }
  const sessionId = sessionIdOf(tokens.accessToken);
  if (!sessionId) {
    return null;
  }
  // アクセストークンの署名は、上の確かめで、データベースの口が確かめている。
  const { data, error } = await deps.db.auth.getUser(tokens.accessToken);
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
    emailKey: toByteaHex(
      loginThrottleKey(deps.linkTokenSecret, email.toLowerCase()),
    ),
    accountKind: loginStatus.accountKind,
  };
}

// 手段の登録の確かめ。この画面のログインの途中と、使えるリンクが、同じアカウントを指すときだけ受け付ける(FR-247)。
async function findPendingWithLink(
  deps: SecondFactorDeps,
  tokens: LoginTokens,
  linkToken: string,
): Promise<
  ({ status: "ok" } & Pending) | { status: "not_pending" | "link_unusable" }
> {
  const link = await checkEnrollmentLink(deps, linkToken);
  if (link.status !== "usable") {
    return { status: "link_unusable" };
  }
  const pending = await findPending(deps, tokens);
  if (!pending) {
    return { status: "not_pending" };
  }
  if (pending.authUserId !== link.authUserId) {
    return { status: "link_unusable" };
  }
  return { status: "ok", ...pending };
}

export async function isAllowed(
  deps: SecondFactorDeps,
  emailKey: string,
): Promise<boolean> {
  const { data, error } = await deps.db.rpc("account_second_factor_allowed", {
    p_email_key: emailKey,
  });
  if (error) {
    throw error;
  }
  return data;
}

// コードの間違いを1回数える(AUTH-028)。数えたあとに止める数に届いたときは、locked を返す。
export async function recordFailure(
  deps: SecondFactorDeps,
  emailKey: string,
): Promise<SecondFactorResult> {
  const { error } = await deps.db.rpc("account_record_second_factor_failure", {
    p_email_key: emailKey,
  });
  if (error) {
    throw error;
  }
  return (await isAllowed(deps, emailKey))
    ? { status: "invalid_code" }
    : { status: "locked" };
}

// Supabase の認証を、その人のログインの途中のトークンで呼ぶクライアントを作る。
export async function authWithSession(
  deps: SecondFactorDeps,
  tokens: LoginTokens,
): Promise<Db> {
  const auth = deps.createAuthClient();
  const { error } = await auth.auth.setSession({
    access_token: tokens.accessToken,
    refresh_token: tokens.refreshToken,
  });
  if (error) {
    throw error;
  }
  return auth;
}

type VerifyOutcome =
  | { status: "verified"; tokens: LoginTokens }
  | { status: "invalid_code" | "rate_limited" };

// 1つの手段で、コードを確かめる。コードが違うときと、手段が見つからないとき(別の人の手段、消された手段)は、
// invalid_code を返す。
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
    if (
      error.code === "mfa_verification_failed" ||
      error.code === "mfa_factor_not_found" ||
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

// 2段階目を終えたことを記録する(account_complete_second_factor)。
// Supabase の認証は、コードが合っても、ログインの状態の ID を変えない。変わったときは、記録したログインの状態と
// 結び付かないため、受け付けない。
async function complete(
  deps: SecondFactorDeps,
  pending: Pending,
  tokens: LoginTokens,
  linkToken: string | null,
): Promise<SecondFactorResult> {
  if (sessionIdOf(tokens.accessToken) !== pending.sessionId) {
    throw new Error(
      "2段階目のあとに、ログインの状態の ID が変わりました。記録したログインの状態と結び付けられません",
    );
  }
  const { data, error } = await deps.db.rpc("account_complete_second_factor", {
    p_session_id: pending.sessionId,
    p_auth_user_id: pending.authUserId,
    p_email_key: pending.emailKey,
    p_link_token_hash: linkToken
      ? toByteaHex(hashLinkToken(linkToken))
      : undefined,
  });
  if (error) {
    throw error;
  }
  if (data.status !== "completed") {
    return { status: "rejected" };
  }
  return {
    status: "verified",
    tokens,
    accountKind: pending.accountKind,
    notificationIds: data.notification_ids ?? [],
    resetMarkerUsed: true,
  };
}

// 手段の名前に入れる日時(日本の時刻)。
export function formatJst(date: Date): string {
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}
