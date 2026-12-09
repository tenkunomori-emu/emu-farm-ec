import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { requireEnv } from "@/lib/env";

import type { Database } from "./database.types";

// ログインしていない人の立場で、データベースを呼ぶ道具。公開してよい鍵だけで呼び、データベースでの立場は anon になる。
// 行ごとの決まりが、だれに見せてもよい行だけを通す(Supabase の公式ページ「Understanding API keys」)。
// 公開のページ(生産者のページ、特定商取引法に基づく表記など)で、ログインの状態によらずに同じものを示すときに使う。
export function createPublicClient(): SupabaseClient<Database> {
  return createClient<Database>(
    requireEnv("SUPABASE_URL"),
    requireEnv("SUPABASE_PUBLISHABLE_KEY"),
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );
}
