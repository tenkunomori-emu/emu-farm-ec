import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

import type { AccountKind } from "./login";

// 退会していない会員か、外されていない管理者かを返す(account_active_account_kind)。
// null: 退会した会員、外したスタッフ、どちらのアカウントでもない。
// データベースの型を作る仕組みは、1つの値を返す関数の戻り値を、null にならない型(string)にする。
// このため、この関数を呼ぶ処理はここにまとめ、戻り値の型に null を書く(CONTRIBUTING.md の「手元の Supabase」)。
// ほかの関数(account_check_password_reset_link、account_check_second_factor_link、account_current_login_status)の中で1つの値として使うため、
// データベースの関数の戻り値は、型(create type)にしない。
export async function activeAccountKind(
  db: SupabaseClient<Database>,
  authUserId: string,
): Promise<AccountKind | null> {
  const { data, error } = await db.rpc("account_active_account_kind", {
    p_auth_user_id: authUserId,
  });
  if (error) {
    throw error;
  }
  const kind: string | null = data;
  if (kind === null) {
    return null;
  }
  if (kind !== "member" && kind !== "admin") {
    throw new Error(`アカウントの種類が分かりません: ${kind}`);
  }
  return kind;
}
