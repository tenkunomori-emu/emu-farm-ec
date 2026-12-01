import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

import { createLinkToken } from "./link-token";
import { SECOND_FACTOR_METHODS_PATH } from "./login-cookie";

// 「知らせ」が、送るときに宛先と中身を読むための読み取り(基本設計書の IF-057、SYS-043)。

export type AccountReadDeps = {
  db: SupabaseClient<Database>;
  linkTokenSecret: string;
  siteUrl: string;
  now: () => Date;
};

export type RegistrationConfirmationRecipient = {
  to: string;
  confirmUrl: string;
};

export type MemberRecipient = { to: string };

// 登録の確認のメール(IF-084)の宛先と、登録の確認(SCR-023)のページのリンク。
// リンクが使えないとき(期限を過ぎた、使った、使えなくした)と、申し込みが消えたときは、null を返す。
// null のときは、メールを送らない(IF-106)。期限は、確かめるときに、期限そのもので決める(AUTH-016)。
export async function getRegistrationConfirmationRecipient(
  deps: AccountReadDeps,
  linkId: string,
): Promise<RegistrationConfirmationRecipient | null> {
  const recipient = await getLinkRecipient(
    deps,
    linkId,
    "registration_confirmation",
    "/signup/confirm",
  );
  return recipient && { to: recipient.to, confirmUrl: recipient.url };
}

export type PasswordResetRecipient = { to: string; resetUrl: string };

// パスワードの再設定のメール(IF-087)の宛先と、新しいパスワードを決める(SCR-027)ページのリンク。
// リンクが使えないとき、退会した会員と外したスタッフのときは、null を返す(IF-106)。
export async function getPasswordResetRecipient(
  deps: AccountReadDeps,
  linkId: string,
): Promise<PasswordResetRecipient | null> {
  const recipient = await getLinkRecipient(
    deps,
    linkId,
    "password_reset",
    "/password-reset/confirm",
  );
  if (!recipient) {
    return null;
  }
  const { data: kind, error } = await deps.db.rpc(
    "account_active_account_kind",
    { p_auth_user_id: recipient.authUserId },
  );
  if (error) {
    throw error;
  }
  return kind ? { to: recipient.to, resetUrl: recipient.url } : null;
}

export type SecondFactorEnrollmentRecipient = { to: string; enrollUrl: string };

// 2段階認証の手段を登録するためのリンクのメール(IF-088)の宛先と、手段の画面(SCR-028)のリンク。
// リンクが使えないとき、退会した会員と外したスタッフのとき、すでに確認済みの手段があるときは、null を返す(IF-106)。
export async function getSecondFactorEnrollmentRecipient(
  deps: AccountReadDeps,
  linkId: string,
): Promise<SecondFactorEnrollmentRecipient | null> {
  const recipient = await getLinkRecipient(
    deps,
    linkId,
    "second_factor_enrollment",
    SECOND_FACTOR_METHODS_PATH,
  );
  if (!recipient) {
    return null;
  }
  const { data: kind, error } = await deps.db.rpc(
    "account_active_account_kind",
    { p_auth_user_id: recipient.authUserId },
  );
  if (error) {
    throw error;
  }
  if (!kind) {
    return null;
  }
  const { data: factorCount, error: countError } = await deps.db.rpc(
    "account_verified_factor_count",
    { p_auth_user_id: recipient.authUserId },
  );
  if (countError) {
    throw countError;
  }
  return factorCount === 0
    ? { to: recipient.to, enrollUrl: recipient.url }
    : null;
}

// 使えるリンクの宛先と、リンクの URL。リンクは、必ずアカウントを指す(表の決まり expiring_links_target_check)。
async function getLinkRecipient(
  deps: AccountReadDeps,
  linkId: string,
  purpose:
    "registration_confirmation" | "password_reset" | "second_factor_enrollment",
  path: string,
): Promise<{ to: string; url: string; authUserId: string } | null> {
  const { data: link, error } = await deps.db
    .from("expiring_links")
    .select("id, auth_user_id")
    .eq("id", linkId)
    .eq("purpose", purpose)
    .is("used_at", null)
    .is("revoked_at", null)
    .gt("expires_at", deps.now().toISOString())
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!link?.auth_user_id) {
    return null;
  }

  const to = await getAuthUserEmail(deps.db, link.auth_user_id);
  if (!to) {
    return null;
  }

  const url = new URL(path, deps.siteUrl);
  url.searchParams.set("token", createLinkToken(deps.linkTokenSecret, link.id));
  return { to, url: url.toString(), authUserId: link.auth_user_id };
}

// 会員への知らせの宛先。退会した会員には、送らない。
export async function getMemberRecipient(
  deps: AccountReadDeps,
  memberId: string,
): Promise<MemberRecipient | null> {
  const { data: member, error } = await deps.db
    .from("members")
    .select("auth_user_id")
    .eq("id", memberId)
    .is("withdrawn_at", null)
    .maybeSingle();
  if (error) {
    throw error;
  }
  // 退会していない会員は、必ずアカウントを指す(表の決まり members_auth_user_check)。
  if (!member?.auth_user_id) {
    return null;
  }

  const to = await getAuthUserEmail(deps.db, member.auth_user_id);
  return to ? { to } : null;
}

// メールアドレスは、Supabase の認証が持つ(SYS-014)。アカウントが消えていれば、null を返す。
async function getAuthUserEmail(
  db: SupabaseClient<Database>,
  authUserId: string,
): Promise<string | null> {
  const { data, error } = await db.auth.admin.getUserById(authUserId);
  if (error) {
    if (error.status === 404) {
      return null;
    }
    throw error;
  }
  return data.user.email ?? null;
}
