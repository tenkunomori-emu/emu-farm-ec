import "server-only";

import { randomUUID } from "node:crypto";

import { requireEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAuthClient } from "@/lib/supabase/auth";
import { createUserClient } from "@/lib/supabase/user";

import * as adminSecondFactorRemoval from "./admin-second-factor-removal";
import * as cleanup from "./cleanup";
import * as expiringLink from "./expiring-link";
import * as invitedAccount from "./invited-account";
import { assertLinkTokenSecret } from "./link-token";
import * as login from "./login";
import * as memberAddresses from "./member-addresses";
import { loginCookieOptions, type LoginCookieOptions } from "./login-cookie";
import * as recipients from "./notification-recipients";
import * as passwordReset from "./password-reset";
import * as reconfirm from "./password-reconfirm";
import * as registration from "./registration";
import { authUserIdOf } from "./login-cookie";
import * as secondFactor from "./second-factor";
import * as secondFactorMethods from "./second-factor-methods";
import * as withdrawal from "./withdrawal";

export type {
  MemberRecipient,
  PasswordResetRecipient,
  RegistrationConfirmationRecipient,
  SecondFactorEnrollmentRecipient,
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
  MemberAddress,
  MemberAddressError,
  MemberAddressField,
  MemberAddressInput,
  MemberAddressResult,
  MemberAddressValue,
} from "./member-addresses";
export {
  ADDRESS_LINE_MAX_LENGTH,
  BUILDING_MAX_LENGTH,
  MEMBER_ADDRESS_LIMIT,
  PREFECTURES,
  RECIPIENT_NAME_MAX_LENGTH,
  validateMemberAddress,
} from "./member-addresses";
export type {
  AccountKind,
  EnrollmentLink,
  LoginEntrance,
  LoginInput,
  LoginResult,
  LoginStatus,
  LoginTokens,
  RefreshResult,
  SecondFactorStep,
} from "./login";
export type {
  EnrollmentLinkCheck,
  EnrollmentStartResult,
  PendingSecondFactor,
  SecondFactorResult,
} from "./second-factor";
export type {
  AdditionFinishResult,
  AdditionStartResult,
  FactorSummary,
  ReauthenticationResult,
  RemovalResult,
  SecondFactorMethods,
} from "./second-factor-methods";
export type {
  AdminRemovalResult,
  SecondFactorRemovalRecord,
} from "./admin-second-factor-removal";
export type { WithdrawalResult } from "./withdrawal";
export type { IssuedLink } from "./expiring-link";
export { expiringLinkTokenHash } from "./expiring-link";
export type { InvitedAccountResult } from "./invited-account";
export type { SignedInAccount } from "./password-reconfirm";
export {
  ADMIN_HOME_PATH,
  ADMIN_LOGIN_PATH,
  AFTER_LOGIN_PATH,
  authUserIdOf,
  LOGIN_COOKIE,
  LOGIN_PATH,
  needsRefresh,
  PRODUCER_HOME_PATH,
  safeNextPath,
  SECOND_FACTOR_METHODS_PATH,
  SECOND_FACTOR_PATH,
  withNextPath,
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
    now: () => new Date(),
    newId: randomUUID,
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

function createSecondFactorDeps(
  clientIp: string | null,
): secondFactor.SecondFactorDeps {
  return {
    createAuthClient: () => createAuthClient(clientIp),
    db: createAdminClient(),
    createUserClient,
    linkTokenSecret: requireLinkTokenSecret(),
    now: () => new Date(),
  };
}

// 2段階認証の確認(SCR-025)。ログインの途中の人が、認証アプリのコードを入れたときに呼ぶ(FR-147)。
export function verifySecondFactor(
  tokens: login.LoginTokens,
  code: string,
  clientIp: string | null,
): Promise<secondFactor.SecondFactorResult> {
  return secondFactor.verifySecondFactor(
    createSecondFactorDeps(clientIp),
    tokens,
    code,
  );
}

// この画面のログインの途中の段階(SCR-025 の表示)。ログインの途中でないときは、null を返す。
export function getPendingSecondFactor(
  accessToken: string,
): Promise<secondFactor.PendingSecondFactor | null> {
  return secondFactor.getPendingSecondFactor(
    { db: createAdminClient(), createUserClient },
    accessToken,
  );
}

// 手段を登録するためのリンクを開いた画面(SCR-028)で、パスワードを確かめる(FR-247、FR-248)。
// 入口は、リンクが指すアカウントの種類で選ぶ。新しいリンクは送らない。
// リンクが指すアカウントと違うアカウントでログインしたときは、そのログインの状態を終わらせ、パスワードの間違いと
// 同じ結果を返す。リンクのアカウントでないことを、表示で分からないようにするためである(AUTH-012)。
export async function logInForEnrollment(
  input: Omit<login.LoginInput, "fromEnrollmentLink">,
  linkToken: string,
  clientIp: string | null,
): Promise<login.LoginResult | { status: "link_unusable" }> {
  const link = await checkEnrollmentLink(linkToken);
  if (link.status !== "usable") {
    return { status: "link_unusable" };
  }
  const deps = createLoginDeps(clientIp);
  const result = await login.logIn(
    deps,
    { ...input, fromEnrollmentLink: true },
    link.accountKind,
  );
  if (
    result.status === "logged_in" &&
    authUserIdOf(result.tokens.accessToken) !== link.authUserId
  ) {
    await login.logOut(deps, result.tokens.accessToken);
    return { status: "failed" };
  }
  return result;
}

// 手段を登録するためのリンクを確かめる(SCR-028 を開いたとき。AUTH-017)。
export function checkEnrollmentLink(
  linkToken: string,
): Promise<secondFactor.EnrollmentLinkCheck> {
  return secondFactor.checkEnrollmentLink(
    { db: createAdminClient() },
    linkToken,
  );
}

// 最初の手段の登録を始める(SCR-028、FR-247)。開いたページでボタンを押したときに呼ぶ。
export function startEnrollment(
  tokens: login.LoginTokens,
  linkToken: string,
  clientIp: string | null,
): Promise<secondFactor.EnrollmentStartResult> {
  return secondFactor.startEnrollment(
    createSecondFactorDeps(clientIp),
    tokens,
    linkToken,
  );
}

// 最初の手段の登録を終える(SCR-028、FR-247)。
export function finishEnrollment(
  tokens: login.LoginTokens,
  linkToken: string,
  factorId: string,
  code: string,
  clientIp: string | null,
): Promise<secondFactor.SecondFactorResult> {
  return secondFactor.finishEnrollment(
    createSecondFactorDeps(clientIp),
    tokens,
    linkToken,
    factorId,
    code,
  );
}

// 手段の画面(SCR-028)の表示。ログインを終えていない人と、確認済みの手段がない人は、null を返す。
export function getSecondFactorMethods(
  accessToken: string,
  clientIp: string | null,
): Promise<secondFactorMethods.SecondFactorMethods | null> {
  return secondFactorMethods.getSecondFactorMethods(
    createSecondFactorDeps(clientIp),
    accessToken,
  );
}

// 追加の前の確かめ直し(FR-251)。パスワードと今の手段のコードを入れたときに呼ぶ。
export function reauthenticateForAddition(
  tokens: login.LoginTokens,
  password: string,
  code: string,
  clientIp: string | null,
): Promise<secondFactorMethods.ReauthenticationResult> {
  return secondFactorMethods.reauthenticateForAddition(
    createSecondFactorDeps(clientIp),
    tokens,
    password,
    code,
  );
}

// 追加を始める(FR-226)。確かめ直しから10分の間だけ受け付ける。
export function startAddition(
  tokens: login.LoginTokens,
  clientIp: string | null,
): Promise<secondFactorMethods.AdditionStartResult> {
  return secondFactorMethods.startAddition(
    createSecondFactorDeps(clientIp),
    tokens,
  );
}

// 追加を終える(FR-226、FR-228)。
export function finishAddition(
  tokens: login.LoginTokens,
  factorId: string,
  code: string,
  clientIp: string | null,
): Promise<secondFactorMethods.AdditionFinishResult> {
  return secondFactorMethods.finishAddition(
    createSecondFactorDeps(clientIp),
    tokens,
    factorId,
    code,
  );
}

// 本人が手段を1つ消す(FR-244、FR-250、FR-251)。パスワードと、残す手段のコードを入れたときに呼ぶ。
export function removeSecondFactor(
  tokens: login.LoginTokens,
  factorId: string,
  password: string,
  code: string,
  clientIp: string | null,
): Promise<secondFactorMethods.RemovalResult> {
  return secondFactorMethods.removeFactor(
    createSecondFactorDeps(clientIp),
    tokens,
    factorId,
    password,
    code,
  );
}

// 会員の退会(SCR-031。FR-157、FR-161、NFR-008、AUTH-045)。パスワードを入れて「退会する」を押したときに呼ぶ。
export function withdrawMember(
  accessToken: string,
  password: string,
  clientIp: string | null,
): Promise<withdrawal.WithdrawalResult> {
  return withdrawal.withdrawMember(
    createSecondFactorDeps(clientIp),
    accessToken,
    password,
  );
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

// この画面が、ログインを終えた(2段階認証が要る人は、2段階目も終えた)ログインの状態なら、その人を返す。
// ほかのモジュールが、データベースの関数に、この画面のログインの状態を渡して確かめさせるときに使う(SYS-018)。
export function getSignedInAccount(
  accessToken: string,
): Promise<reconfirm.SignedInAccount | null> {
  return reconfirm.findSignedInAccount(
    createSecondFactorDeps(null),
    accessToken,
  );
}

// 管理者が、生産者の2段階認証の手段の登録をすべて消す(SCR-048。FR-234、FR-245、FR-254)。
// removed のときは、入口が、返した id で知らせを送る(FR-228)。
export function removeProducerSecondFactors(
  accessToken: string,
  producerId: string,
): Promise<adminSecondFactorRemoval.AdminRemovalResult> {
  return adminSecondFactorRemoval.removeProducerSecondFactors(
    { db: createAdminClient(), getSignedInAccount },
    accessToken,
    producerId,
  );
}

// 生産者の、2段階認証の手段を消した記録(SCR-048、SCR-007。FR-254)。新しい順に返す。
export function listProducerSecondFactorRemovals(
  accessToken: string,
  producerId: string,
): Promise<adminSecondFactorRemoval.SecondFactorRemovalRecord[]> {
  return adminSecondFactorRemoval.listProducerSecondFactorRemovals(
    { createUserClient },
    accessToken,
    producerId,
  );
}

// ほかのモジュールが送る期限のあるリンクを出す(SYS-049)。リンクの記録は、使うモジュールの関数が作る。
export function issueExpiringLink(): expiringLink.IssuedLink {
  return expiringLink.issueExpiringLink({
    linkTokenSecret: requireLinkTokenSecret(),
    now: () => new Date(),
    newId: randomUUID,
  });
}

// 期限のあるリンクの URL。ほかのモジュールが、知らせのメールに入れるときに使う(SYS-049)。
export function expiringLinkUrl(path: string, linkId: string): string {
  return expiringLink.expiringLinkUrl(
    {
      linkTokenSecret: requireLinkTokenSecret(),
      siteUrl: requireEnv("SITE_URL"),
    },
    path,
    linkId,
  );
}

// 招待への同意で、会員のアカウントを作るための Supabase の認証のアカウントを、本人が決めたパスワードで作る(FR-003、FR-255)。
// 入口は、パスワードの長さを確かめてから呼ぶ(checkPassword)。会員にするのは、招待を持つモジュールのデータベースの関数である。
export function createInvitedAccount(
  email: string,
  password: string,
): Promise<invitedAccount.InvitedAccountResult> {
  return invitedAccount.createInvitedAccount(
    { db: createAdminClient() },
    email,
    password,
  );
}

// 会員にしなかったアカウントを、その場で消す(FR-233)。消せなかったときは、1時間ごとの処理が消す(AUTH-019)。
export function deleteInvitedAccount(authUserId: string): Promise<void> {
  return invitedAccount.deleteInvitedAccount(
    { db: createAdminClient() },
    authUserId,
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

export function getSecondFactorEnrollmentRecipient(linkId: string) {
  return recipients.getSecondFactorEnrollmentRecipient(
    createReadDeps(),
    linkId,
  );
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

export function deleteWithdrawnAccounts(): Promise<cleanup.CleanupResult> {
  return cleanup.deleteWithdrawnAccounts(createCleanupDeps());
}

function createCleanupDeps(): cleanup.CleanupDeps {
  return { db: createAdminClient(), now: () => new Date() };
}

// 送り先の住所(SCR-030。FR-153、FR-154)。ログインした会員のトークンで読み書きする(SYS-018)。
// 一覧は、ログインを終えた会員でないときは、null を返す。
export function listMemberAddresses(
  accessToken: string,
): Promise<memberAddresses.MemberAddress[] | null> {
  return memberAddresses.listMemberAddresses({ createUserClient }, accessToken);
}

export function addMemberAddress(
  accessToken: string,
  value: memberAddresses.MemberAddressValue,
): Promise<memberAddresses.MemberAddressResult> {
  return memberAddresses.addMemberAddress(
    { createUserClient },
    accessToken,
    value,
  );
}

export function updateMemberAddress(
  accessToken: string,
  addressId: string,
  value: memberAddresses.MemberAddressValue,
): Promise<memberAddresses.MemberAddressResult> {
  return memberAddresses.updateMemberAddress(
    { createUserClient },
    accessToken,
    addressId,
    value,
  );
}

export function setDefaultMemberAddress(
  accessToken: string,
  addressId: string,
): Promise<memberAddresses.MemberAddressResult> {
  return memberAddresses.setDefaultMemberAddress(
    { createUserClient },
    accessToken,
    addressId,
  );
}

export function deleteMemberAddress(
  accessToken: string,
  addressId: string,
): Promise<memberAddresses.MemberAddressResult> {
  return memberAddresses.deleteMemberAddress(
    { createUserClient },
    accessToken,
    addressId,
  );
}
