import "server-only";

import { randomUUID } from "node:crypto";

import { requireEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAuthClient } from "@/lib/supabase/auth";
import { createUserClient } from "@/lib/supabase/user";

import * as cleanup from "./cleanup";
import { assertLinkTokenSecret } from "./link-token";
import * as login from "./login";
import { loginCookieOptions, type LoginCookieOptions } from "./login-cookie";
import * as recipients from "./notification-recipients";
import * as passwordReset from "./password-reset";
import * as registration from "./registration";

export type {
  MemberRecipient,
  PasswordResetRecipient,
  RegistrationConfirmationRecipient,
} from "./notification-recipients";
export type {
  PasswordResetAccountKind,
  PasswordResetLinkStatus,
  PasswordResetResult,
} from "./password-reset";
export type {
  RegistrationApplication,
  RegistrationApplicationError,
  RegistrationApplicationInput,
  RegistrationApplicationValidation,
  RegistrationConfirmation,
} from "./registration";
export type { PasswordError } from "./registration";
export {
  checkPassword,
  isValidEmail,
  normalizeEmail,
  PASSWORD_MIN_LENGTH,
  validateRegistrationApplication,
} from "./registration";
export {
  isResetMarker,
  RESET_MARKER_COOKIE,
  RESET_MARKER_MAX_AGE_SECONDS,
} from "./login-throttle";
export type {
  AccountKind,
  LoginEntrance,
  LoginInput,
  LoginResult,
  LoginStatus,
  LoginTokens,
  RefreshResult,
} from "./login";
export {
  ADMIN_HOME_PATH,
  ADMIN_LOGIN_PATH,
  ADMIN_SECOND_FACTOR_PATH,
  AFTER_LOGIN_PATH,
  LOGIN_COOKIE,
  LOGIN_PATH,
  needsRefresh,
  safeNextPath,
} from "./login-cookie";

// ログインの状態の Cookie の設定(AUTH-002)。
export function currentLoginCookieOptions(): LoginCookieOptions {
  return loginCookieOptions({
    appEnv: process.env.APP_ENV,
    // Vercel が、デプロイに自動で設定する値(Vercel の公式ページ「System environment variables」)。
    onVercel: process.env.VERCEL === "1",
  });
}

function createLoginDeps(clientIp: string | null): login.LoginDeps {
  return {
    createAuthClient: () => createAuthClient(clientIp),
    db: createAdminClient(),
    createUserClient,
    linkTokenSecret: requireLinkTokenSecret(),
  };
}

// メールアドレスとパスワードでログインする(FR-145、FR-146)。ログインの入口が、入力を確かめてから呼ぶ。
// 管理者の入口は、entrance を admin にする。
export function logIn(
  input: login.LoginInput,
  clientIp: string | null,
  entrance: login.LoginEntrance = "member",
): Promise<login.LoginResult> {
  return login.logIn(createLoginDeps(clientIp), input, entrance);
}

// アクセストークンを更新する。proxy(src/proxy.ts)が呼ぶ。
export function refreshLogin(
  refreshToken: string,
  clientIp: string | null,
): Promise<login.RefreshResult> {
  return login.refreshLogin(
    { createAuthClient: () => createAuthClient(clientIp) },
    refreshToken,
  );
}

// 求めのたびの確かめ(AUTH-030)。ログインしている会員の id を返す。受け付けないときは、null を返す。
export function getCurrentMemberId(
  accessToken: string,
): Promise<string | null> {
  return login.currentMemberId({ createUserClient }, accessToken);
}

// この画面のログインの状態と、アカウントの種類(AUTH-013、AUTH-023、AUTH-030)。
// 会員と管理者の画面、2段階認証の確認と手段の画面の行き先を決める。
export function getLoginStatus(
  accessToken: string,
): Promise<login.LoginStatus | null> {
  return login.currentLoginStatus({ createUserClient }, accessToken);
}

// ログアウト(AUTH-031)。操作をした画面のログインの状態だけを終わらせる。
export function logOut(
  accessToken: string,
  clientIp: string | null,
): Promise<void> {
  return login.logOut(
    { createAuthClient: () => createAuthClient(clientIp), createUserClient },
    accessToken,
  );
}

function requireLinkTokenSecret(): string {
  const linkTokenSecret = requireEnv("LINK_TOKEN_SECRET");
  assertLinkTokenSecret(linkTokenSecret);
  return linkTokenSecret;
}

function createReadDeps(): recipients.AccountReadDeps {
  const linkTokenSecret = requireLinkTokenSecret();
  return {
    db: createAdminClient(),
    linkTokenSecret,
    siteUrl: requireEnv("SITE_URL"),
    now: () => new Date(),
  };
}

export function getRegistrationConfirmationRecipient(linkId: string) {
  return recipients.getRegistrationConfirmationRecipient(
    createReadDeps(),
    linkId,
  );
}

export function getMemberRecipient(memberId: string) {
  return recipients.getMemberRecipient(createReadDeps(), memberId);
}

export function getPasswordResetRecipient(linkId: string) {
  return recipients.getPasswordResetRecipient(createReadDeps(), linkId);
}

// パスワードの再設定の申し込みを処理し、送る知らせの id を返す。送る知らせがないときは、null を返す。
// 入口は、メールアドレスの形を確かめ、応答を返したあとに呼ぶ(FR-152)。
export function requestPasswordReset(email: string): Promise<string | null> {
  return passwordReset.requestPasswordReset(
    {
      db: createAdminClient(),
      linkTokenSecret: requireLinkTokenSecret(),
      now: () => new Date(),
      newId: randomUUID,
    },
    email,
  );
}

// 新しいパスワードを決めるページ(SCR-027)を開いたときに、リンクが使えるかを確かめる(AUTH-017)。
export function checkPasswordResetLink(
  token: string,
): Promise<passwordReset.PasswordResetLinkStatus> {
  return passwordReset.checkPasswordResetLink(
    { db: createAdminClient() },
    token,
  );
}

// 新しいパスワードを決める(SCR-027)。入口は、パスワードの長さを確かめてから呼ぶ(checkPassword)。
export function resetPassword(
  token: string,
  password: string,
): Promise<passwordReset.PasswordResetResult> {
  return passwordReset.resetPassword(
    { db: createAdminClient(), linkTokenSecret: requireLinkTokenSecret() },
    token,
    password,
  );
}

// 会員の登録の申し込みを処理し、送る知らせの id を返す。送る知らせがないときは、null を返す。
// 入口は、入力を確かめ(validateRegistrationApplication)、応答を返したあとに呼ぶ(FR-142)。
export function applyForRegistration(
  application: registration.RegistrationApplication,
): Promise<string | null> {
  return registration.applyForRegistration(
    {
      db: createAdminClient(),
      linkTokenSecret: requireLinkTokenSecret(),
      now: () => new Date(),
      newId: randomUUID,
    },
    application,
  );
}

// 登録の確認のリンクで、会員にする。登録の確認のページで「登録を完了する」が押されたときに呼ぶ(AUTH-017)。
export function confirmRegistration(
  token: string,
): Promise<registration.RegistrationConfirmation> {
  return registration.confirmRegistration({ db: createAdminClient() }, token);
}

// 1時間ごとの定期実行の処理の入口が呼ぶ(OPS-039)。
export function deleteExpiredApplications(): Promise<cleanup.CleanupResult> {
  return cleanup.deleteExpiredApplications(createCleanupDeps());
}

export function deleteFinishedLinks(): Promise<number> {
  return cleanup.deleteFinishedLinks(createCleanupDeps());
}

export function deleteExpiredPendingLogins(): Promise<number> {
  return cleanup.deleteExpiredPendingLogins(createCleanupDeps());
}

export function deleteIdleLoginThrottles(): Promise<number> {
  return cleanup.deleteIdleLoginThrottles(createCleanupDeps());
}

function createCleanupDeps(): cleanup.CleanupDeps {
  return { db: createAdminClient(), now: () => new Date() };
}
