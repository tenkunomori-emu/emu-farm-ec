import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

// 「知らせ」が、送るときに管理者の宛先を読むための読み取り(基本設計書の IF-057、SYS-043)。
// 管理者(ENT-025)のデータを持つのは「管理者の機能」である(SYS-041)。

export type AdminReadDeps = { db: SupabaseClient<Database> };

export type AdminRecipient = { to: string };

// 管理者への知らせの宛先。外したスタッフには、送らない(FR-205)。
// メールアドレスは、Supabase の認証が持つ(SYS-014)。アカウントが消えていれば、null を返す。
export async function getAdminRecipient(
  deps: AdminReadDeps,
  adminId: string,
): Promise<AdminRecipient | null> {
  const { data: admin, error } = await deps.db
    .from("admins")
    .select("auth_user_id")
    .eq("id", adminId)
    .is("removed_at", null)
    .maybeSingle();
  if (error) {
    throw error;
  }
  // 外されていない管理者は、必ずアカウントを指す(表の決まり admins_auth_user_check)。
  if (!admin?.auth_user_id) {
    return null;
  }

  const { data, error: userError } = await deps.db.auth.admin.getUserById(
    admin.auth_user_id,
  );
  if (userError) {
    if (userError.status === 404) {
      return null;
    }
    throw userError;
  }
  return data.user.email ? { to: data.user.email } : null;
}
