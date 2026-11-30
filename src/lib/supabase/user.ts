import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { requireEnv } from "@/lib/env";

import type { Database } from "./database.types";

// ログインしている人の求めで、その人のログインの状態で、データベースを呼ぶ道具(基本設計書の AUTH-040)。
// 公開してよい鍵と、その人のアクセストークンで呼ぶ。データベースでの立場は authenticated になり、
// 行ごとの決まりが、その人の行だけを通す(Supabase の公式ページ「Understanding API keys」)。
// 公開してよい鍵も、ブラウザには渡さない(AUTH-005)。
// Supabase の認証は、このクライアントで呼ばない(呼ぶときは、src/lib/supabase/auth.ts の道具を使う)。
export function createUserClient(
  accessToken: string,
): SupabaseClient<Database> {
  return createClient<Database>(
    requireEnv("SUPABASE_URL"),
    requireEnv("SUPABASE_PUBLISHABLE_KEY"),
    {
      accessToken: async () => accessToken,
    },
  );
}
