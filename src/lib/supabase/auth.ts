import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isIP } from "node:net";

import { requireEnv } from "@/lib/env";

import type { Database } from "./database.types";

// ログイン、ログインの状態の更新、ログアウトで、Supabase の認証を呼ぶ道具(基本設計書の AUTH-001)。
// 秘密の鍵で呼び、利用者の IP アドレスを Sb-Forwarded-For で渡す。Supabase の認証が、送り元の IP アドレスごとに
// 回数を制限するためである。IP アドレスを渡せるのは、秘密の鍵で呼んだときだけである(Supabase の公式ページ「Rate limits」)。
//
// 求めごとに新しく作り、ほかの処理と共有しない。パスワードでログインすると、このクライアントは、そのあとの呼び出しに
// 利用者のアクセストークンを付けるためである。データベースは、このクライアントで呼ばない(AUTH-040、AUTH-041)。
export function createAuthClient(
  clientIp: string | null,
): SupabaseClient<Database> {
  const headers: Record<string, string> = {};
  // 形の正しい IP アドレスだけを渡す。ローカルの開発のように分からないときは、渡さない。
  if (clientIp && isIP(clientIp)) {
    headers["Sb-Forwarded-For"] = clientIp;
  }
  return createClient<Database>(
    requireEnv("SUPABASE_URL"),
    requireEnv("SUPABASE_SECRET_KEY"),
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: { headers },
    },
  );
}
