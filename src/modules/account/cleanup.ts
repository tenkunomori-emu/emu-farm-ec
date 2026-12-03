import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

// 1時間ごとの定期実行の処理のうち、「会員とログイン」の分(基本設計書の OPS-039)。
// 何度呼ばれても、遅れて呼ばれても、同じ結果になる(SYS-024、OPS-032)。消す対象は、期限そのもので決まる(AUTH-016)。

// 1回の呼び出しで扱う件数の上限(OPS-031)。残りは、次の回に回す。
export const CLEANUP_LIMIT = 100;

export type CleanupDeps = {
  db: SupabaseClient<Database>;
  now: () => Date;
};

export type CleanupResult = { deleted: number; failed: number };

// 確認されなかった申し込みを、メールアドレスごと消す(AUTH-019)。
// 消すのは、会員を指していない Supabase Auth のアカウントで、作ってから1時間を過ぎたものである。
// リンクの有無では選ばない(申し込みの記録に失敗して、リンクのないアカウントが残ることがあるため)。
// アカウントを消すと、登録の確認のリンクと知らせも、一緒に消える。
// 選んだあとに会員になったアカウントは、データベースの制約(members_auth_user_check)が、消させない。
export async function deleteExpiredApplications(
  deps: CleanupDeps,
  limit: number = CLEANUP_LIMIT,
): Promise<CleanupResult> {
  const { data: authUserIds, error } = await deps.db.rpc(
    "account_list_expired_applications",
    { p_limit: limit },
  );
  if (error) {
    throw error;
  }

  const result: CleanupResult = { deleted: 0, failed: 0 };
  for (const authUserId of authUserIds) {
    const { error: deleteError } =
      await deps.db.auth.admin.deleteUser(authUserId);
    // すでに消えているとき(同じ回が2度動いた、同時に申し込み直された)は、消えたものとして数える。
    if (deleteError && deleteError.status !== 404) {
      // 1件が失敗しても、残りは続ける。メールアドレスは、ログに出さない。
      console.error(
        `確認されなかった申し込み ${authUserId} を消せなかった`,
        deleteError,
      );
      result.failed += 1;
      continue;
    }
    result.deleted += 1;
  }
  return result;
}

// 退会の書き込みのあと、消せなかった Supabase の認証のアカウントを消し直す(AUTH-034、AUTH-038)。
// 消すと、会員の行の auth_user_id は外部キーで空になり、次の回からは選ばれない。
// 消せない間も、退会した会員はログインできない(AUTH-030)。
export async function deleteWithdrawnAccounts(
  deps: CleanupDeps,
  limit: number = CLEANUP_LIMIT,
): Promise<CleanupResult> {
  const { data: authUserIds, error } = await deps.db.rpc(
    "account_list_withdrawn_accounts",
    { p_limit: limit },
  );
  if (error) {
    throw error;
  }

  const result: CleanupResult = { deleted: 0, failed: 0 };
  for (const authUserId of authUserIds) {
    const { error: deleteError } =
      await deps.db.auth.admin.deleteUser(authUserId);
    // すでに消えているとき(同じ回が2度動いた)は、消えたものとして数える。
    if (deleteError && deleteError.status !== 404) {
      // 1件が失敗しても、残りは続ける。
      console.error(
        `退会した会員のアカウント ${authUserId} を消せなかった`,
        deleteError,
      );
      result.failed += 1;
      continue;
    }
    result.deleted += 1;
  }
  return result;
}

// 役目を終えた登録の確認、パスワードの再設定、2段階認証の手段の登録のリンク(使われた、使えなくした、期限を過ぎた)を
// 消す(AUTH-018)。
// リンクを宛先にした知らせも、一緒に消える。消した数を返す。
export async function deleteFinishedLinks(
  deps: CleanupDeps,
  limit: number = CLEANUP_LIMIT,
): Promise<number> {
  const { data: links, error } = await deps.db
    .from("expiring_links")
    .select("id")
    .in("purpose", [
      "registration_confirmation",
      "password_reset",
      "second_factor_enrollment",
    ])
    .or(
      `used_at.not.is.null,revoked_at.not.is.null,expires_at.lte.${deps.now().toISOString()}`,
    )
    .order("created_at")
    .limit(limit);
  if (error) {
    throw error;
  }
  if (links.length === 0) {
    return 0;
  }

  const { error: deleteError } = await deps.db
    .from("expiring_links")
    .delete()
    .in(
      "id",
      links.map((link) => link.id),
    );
  if (deleteError) {
    throw deleteError;
  }
  return links.length;
}

// 期限を過ぎたログインの途中(2段階認証が要る人が、パスワードを確かめてから1時間のうちに2段階目を終えなかったもの)を、
// Supabase の認証のログインの状態と一緒に消す(AUTH-023、AUTH-031)。消した数を返す。
// 期限を過ぎたログインの途中は、消す前から、求めのたびの確かめで受け付けない。
export async function deleteExpiredPendingLogins(
  deps: CleanupDeps,
  limit: number = CLEANUP_LIMIT,
): Promise<number> {
  const { data, error } = await deps.db.rpc(
    "account_delete_expired_pending_logins",
    { p_limit: limit },
  );
  if (error) {
    throw error;
  }
  return data;
}

// 役目を終えたログインの制限の記録(数が0で、使える印がない)を消す(AUTH-026、OPS-039)。消した数を返す。
export async function deleteIdleLoginThrottles(
  deps: CleanupDeps,
  limit: number = CLEANUP_LIMIT,
): Promise<number> {
  const { data, error } = await deps.db.rpc(
    "account_delete_idle_login_throttles",
    { p_limit: limit },
  );
  if (error) {
    throw error;
  }
  return data;
}
