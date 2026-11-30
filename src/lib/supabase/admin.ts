import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { requireEnv } from "@/lib/env";

import type { Database } from "./database.types";

// 管理用の鍵(Supabase の秘密の鍵)で、データベースと Supabase の認証を呼ぶ道具。
// ログインしている人がいない処理(登録、メールのリンクの処理、期限で動く処理など)だけが使う(基本設計書の AUTH-041)。
export function createAdminClient(): SupabaseClient<Database> {
  return createClient<Database>(
    requireEnv("SUPABASE_URL"),
    requireEnv("SUPABASE_SECRET_KEY"),
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );
}
