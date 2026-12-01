import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

import { createLinkToken, hashLinkToken } from "./link-token";

// 会員の登録の申し込み(FR-139〜FR-144、FR-162、FR-212。基本設計書の AUTH-019、AUTH-020)。
// 入口は、入力を確かめ(validateRegistrationApplication)、どの場合も同じ表示を返してから、
// 申し込みの処理(applyForRegistration)を行う。画面の表示と応答の時間で、
// 会員のメールアドレスかどうかを見分けられないようにするためである(FR-142)。

// パスワードの長さ。下限は8文字。上限は、Supabase Auth がハッシュに使う bcrypt が扱える72バイトまで。
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72;

// メールアドレスの長さの上限(RFC 5321)。
const EMAIL_MAX_LENGTH = 254;

// 登録の確認のリンクの期限(AUTH-016、NFR-002)。
const LINK_LIFETIME_MS = 60 * 60 * 1000;

export type RegistrationApplicationInput = {
  email: string;
  password: string;
  agreedToTerms: boolean;
};

export type RegistrationApplication = { email: string; password: string };

export type RegistrationApplicationError =
  "email_invalid" | PasswordError | "terms_not_agreed";

export type RegistrationApplicationValidation =
  | { ok: true; application: RegistrationApplication }
  | { ok: false; errors: RegistrationApplicationError[] };

// メールアドレスは、前後の空白を除き、小文字にそろえて使う(データベースの関数 account_find_registration_target と同じ)。
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

// メールアドレスの形を確かめる。正規化したもの(normalizeEmail)を渡す。
// 形の確かめは、明らかな誤りを除くだけにする。本人のメールアドレスかどうかは、メールのリンクで確かめる(FR-140、FR-149)。
export function isValidEmail(email: string): boolean {
  return (
    email.length <= EMAIL_MAX_LENGTH && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  );
}

export type PasswordError = "password_too_short" | "password_too_long";

// パスワードの長さを確かめる。会員の登録の申し込みと、パスワードの再設定で、同じ決まりを使う。
export function checkPassword(password: string): PasswordError | null {
  if ([...password].length < PASSWORD_MIN_LENGTH) {
    return "password_too_short";
  }
  if (Buffer.byteLength(password, "utf8") > PASSWORD_MAX_BYTES) {
    return "password_too_long";
  }
  return null;
}

// 申し込みの入力を確かめる。メールアドレスが登録済みかどうかは、ここでは確かめない(FR-142)。
export function validateRegistrationApplication(
  input: RegistrationApplicationInput,
): RegistrationApplicationValidation {
  const errors: RegistrationApplicationError[] = [];
  const email = normalizeEmail(input.email);

  if (!isValidEmail(email)) {
    errors.push("email_invalid");
  }
  const passwordError = checkPassword(input.password);
  if (passwordError) {
    errors.push(passwordError);
  }
  // 購入者向けの利用規約とプライバシーポリシーに同意したときに限り、受け付ける(FR-212)。
  if (!input.agreedToTerms) {
    errors.push("terms_not_agreed");
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, application: { email, password: input.password } };
}

export type RegistrationDeps = {
  db: SupabaseClient<Database>;
  linkTokenSecret: string;
  now: () => Date;
  newId: () => string;
};

const targetKinds = [
  "new",
  "pending",
  "member",
  "admin",
  "withdrawing",
] as const;

// 申し込みを処理し、送る知らせの id を返す。送る知らせがないときは、null を返す。
// 申し込まれたメールアドレスで、することを分ける(見分けるのは、データベースの記録である。AUTH-003、AUTH-004)。
//   新しいメールアドレス(退会した会員のものを含む。FR-162): アカウントを作り、登録の確認のリンクと知らせを記録する(FR-140)。
//   確認を待っている申し込み: 前のアカウントを消してから、新しいメールアドレスと同じことをする(AUTH-019)。
//   会員: アカウントを作らず、すでに登録されている知らせを記録する(FR-144)。
//   管理者: アカウントを作らず、管理者のアカウントも消さず、会員に登録できない知らせを記録する(FR-143、IF-085)。
//   退会の途中(アカウントを消す前。外したスタッフのアカウントを消す前を含む): 何もしない。
//   アカウントは、定期実行の処理が消す(AUTH-035、AUTH-038)。
// パスワードは、Supabase Auth にだけ渡し、データベースにも、ログにも残さない(AUTH-020)。
export async function applyForRegistration(
  deps: RegistrationDeps,
  application: RegistrationApplication,
): Promise<string | null> {
  const { data: target, error } = await deps.db.rpc(
    "account_find_registration_target",
    { p_email: application.email },
  );
  if (error) {
    throw error;
  }
  const kind = targetKinds.find((k) => k === target.kind);
  if (!kind) {
    throw new Error(`申し込みの分け方が分かりません: ${target.kind}`);
  }

  switch (kind) {
    case "new":
      return await createApplication(deps, application);
    case "pending":
      await deletePendingApplication(deps, requireValue(target.auth_user_id));
      return await createApplication(deps, application);
    case "member":
      return await recordAlreadyRegistered(
        deps,
        requireValue(target.member_id),
      );
    case "admin":
      return await recordMemberRegistrationRefused(
        deps,
        requireValue(target.admin_id),
      );
    case "withdrawing":
      return null;
  }
}

// アカウントを作り、登録の確認のリンクと知らせを記録する。
// 同じメールアドレスの申し込みが同時に届き、先にアカウントが作られていたときと、
// 作ったアカウントが、あとから届いた申し込みに消されていたときは、何もしない(あとの申し込みが、メールを送る)。
async function createApplication(
  deps: RegistrationDeps,
  application: RegistrationApplication,
): Promise<string | null> {
  // メールアドレスの確認が済んだかどうかの正本は、会員の記録である(AUTH-004)。Supabase Auth の側は、確認済みで作る。
  const created = await deps.db.auth.admin.createUser({
    email: application.email,
    password: application.password,
    email_confirm: true,
  });
  if (created.error) {
    // 同時の申し込みでは、Supabase Auth が、メールアドレスの重なりを、決まったエラー(email_exists)で返すとは限らない
    // (データベースの一意の決まりに当たると、500 を返す)。エラーの種類では見分けず、アカウントができたかを読み直す。
    if (await accountExists(deps, application.email)) {
      return null;
    }
    throw created.error;
  }

  const linkId = deps.newId();
  const notificationId = deps.newId();
  const tokenHash = hashLinkToken(
    createLinkToken(deps.linkTokenSecret, linkId),
  );
  // 記録に失敗したときに残るアカウントは、確認されなかった申し込みとして、定期実行の処理が消す(AUTH-019)。
  const { error } = await deps.db.rpc("account_record_registration", {
    p_auth_user_id: created.data.user.id,
    p_link_id: linkId,
    p_token_hash: `\\x${tokenHash.toString("hex")}`,
    p_expires_at: new Date(
      deps.now().getTime() + LINK_LIFETIME_MS,
    ).toISOString(),
    p_notification_id: notificationId,
  });
  if (error) {
    // 23503(外部キー違反): 作ったアカウントが、すでに消されている。
    if (error.code === "23503") {
      return null;
    }
    throw error;
  }
  return notificationId;
}

async function accountExists(
  deps: RegistrationDeps,
  email: string,
): Promise<boolean> {
  const { data: target, error } = await deps.db.rpc(
    "account_find_registration_target",
    { p_email: email },
  );
  if (error) {
    throw error;
  }
  return target.kind !== "new";
}

// 確認を待っている申し込みのアカウントを消す。リンクと知らせは、一緒に消える。
async function deletePendingApplication(
  deps: RegistrationDeps,
  authUserId: string,
): Promise<void> {
  const { error } = await deps.db.auth.admin.deleteUser(authUserId);
  // すでに消えているとき(同時の申し込み、定期実行の処理)は、そのまま進める。
  if (error && error.status !== 404) {
    throw error;
  }
}

async function recordAlreadyRegistered(
  deps: RegistrationDeps,
  memberId: string,
): Promise<string> {
  const notificationId = deps.newId();
  const { error } = await deps.db.rpc(
    "notification_record_already_registered",
    { p_notification_id: notificationId, p_member_id: memberId },
  );
  if (error) {
    throw error;
  }
  return notificationId;
}

async function recordMemberRegistrationRefused(
  deps: RegistrationDeps,
  adminId: string,
): Promise<string> {
  const notificationId = deps.newId();
  const { error } = await deps.db.rpc(
    "notification_record_member_registration_refused",
    { p_notification_id: notificationId, p_admin_id: adminId },
  );
  if (error) {
    throw error;
  }
  return notificationId;
}

function requireValue(value: string | null): string {
  if (!value) {
    throw new Error("申し込みを分けた結果に、指す先がありません");
  }
  return value;
}

export type RegistrationConfirmation =
  "confirmed" | "already_confirmed" | "expired" | "not_found";

const confirmations: readonly RegistrationConfirmation[] = [
  "confirmed",
  "already_confirmed",
  "expired",
  "not_found",
];

// リンクの値は、HMAC-SHA256 を base64url で表した43文字である(link-token.ts)。
const LINK_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

// 登録の確認のリンクで、会員にする(FR-141、FR-220)。登録の確認のページで「登録を完了する」が押されたときに呼ぶ。
// リンクを開いただけでは、呼ばない(AUTH-017)。扱う行は、リンクの値だけで決める(AUTH-041)。
//   confirmed: 会員にした。already_confirmed: すでに会員になっている。expired: 期限を過ぎた。not_found: リンクがない。
export async function confirmRegistration(
  deps: Pick<RegistrationDeps, "db">,
  token: string,
): Promise<RegistrationConfirmation> {
  if (!LINK_TOKEN_PATTERN.test(token)) {
    return "not_found";
  }
  const { data, error } = await deps.db.rpc("account_confirm_registration", {
    p_token_hash: `\\x${hashLinkToken(token).toString("hex")}`,
  });
  if (error) {
    throw error;
  }
  const confirmation = confirmations.find((c) => c === data);
  if (!confirmation) {
    throw new Error(`登録の確認の結果が分かりません: ${data}`);
  }
  return confirmation;
}
