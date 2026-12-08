import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { requireEnv } from "@/lib/env";

import type { Database } from "./database.types";

// 管理用の鍵(Supabase の秘密の鍵)で、データベースと Supabase の認証を呼ぶ道具。
// 使う場所は、基本設計書の AUTH-041 が決めている。ログインしている人がいない処理(登録、メールのリンクの処理、期限で動く処理など)と、
// ログインしている人の操作のうち、本人を確かめたあとにだけ行う書き込みと、管理者の操作の書き込みである。
// ログインしている人の操作では、求めのたびの確かめを通ったログインの状態の ID を、データベースの関数に渡し、関数がもう一度確かめる。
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
