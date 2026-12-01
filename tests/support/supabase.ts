import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import postgres from "postgres";

import type { Database } from "@/lib/supabase/database.types";

// 単体テストと結合テストが、ローカルの Supabase に接続するための道具(基本設計書の TST-004、TST-013)。
// テストは、データベースを置き換えない。接続先がローカルでなければ、何もせずに止まる。

const localHosts = ["127.0.0.1", "localhost"];

function requireLocalUrl(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `環境変数 ${name} が設定されていません。.env.example を見て、.env.local に設定してください`,
    );
  }
  if (!localHosts.includes(new URL(value).hostname)) {
    throw new Error(
      `環境変数 ${name} が、ローカルの Supabase を指していません。テストは、ローカルの Supabase でだけ動かします`,
    );
  }
  return value;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`環境変数 ${name} が設定されていません`);
  }
  return value;
}

// シークレットキーのクライアント。サーバーの処理(src/lib/supabase/admin.ts)と同じ権限で呼ぶ。
export function createTestSupabase(): SupabaseClient<Database> {
  return createClient<Database>(
    requireLocalUrl("SUPABASE_URL"),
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

// 公開してよい鍵と、利用者のアクセストークンのクライアント。サーバーの処理(src/lib/supabase/user.ts)と同じ立場で呼ぶ。
export function createTestUserClient(
  accessToken: string,
): SupabaseClient<Database> {
  return createClient<Database>(
    requireLocalUrl("SUPABASE_URL"),
    requireEnv("SUPABASE_PUBLISHABLE_KEY"),
    { accessToken: async () => accessToken },
  );
}

// Supabase Auth のアカウントの、ログインの状態の数を数える。Supabase Auth の操作では読めないため、データベースに直接接続して読む。
export async function countAuthSessions(authUserId: string): Promise<number> {
  const sql = postgres(requireLocalUrl("TEST_DATABASE_URL"), {
    max: 1,
    onnotice: () => {},
  });
  try {
    const [row] = await sql<{ count: number }[]>`
      select count(*)::integer as count from auth.sessions where user_id = ${authUserId}
    `;
    return row.count;
  } finally {
    await sql.end();
  }
}

// ローカルの Supabase の記録を、すべて消す。
// すべての記録を扱う処理(定期実行の処理の入口など)のテスト(*.serial.test.ts)が、テストごとに呼ぶ(TST-023)。
// シークレットキーには、記録を消す権限がない表がある。テストのために権限を足さず、データベースに直接接続して消す。
export async function resetDatabase(): Promise<void> {
  const sql = postgres(requireLocalUrl("TEST_DATABASE_URL"), {
    max: 1,
    onnotice: () => {},
  });
  try {
    await sql.begin(async (tx) => {
      const tables = await tx<{ name: string }[]>`
        select quote_ident(schemaname) || '.' || quote_ident(tablename) as name
        from pg_tables
        where schemaname = 'public'
      `;
      if (tables.length > 0) {
        await tx.unsafe(
          `truncate ${tables.map((table) => table.name).join(", ")} cascade`,
        );
      }
      await tx`delete from auth.users`;
    });
  } finally {
    await sql.end();
  }
}

// Supabase Auth のアカウントを作った日時を、過去の日時にする。期限を、時間がたつのを待たずに確かめるためである(TST-025)。
// 作った日時は、Supabase Auth の操作では変えられないため、データベースに直接接続して変える。
export async function backdateAuthUser(
  authUserId: string,
  createdAt: Date,
): Promise<void> {
  const sql = postgres(requireLocalUrl("TEST_DATABASE_URL"), {
    max: 1,
    onnotice: () => {},
  });
  try {
    await sql`update auth.users set created_at = ${createdAt} where id = ${authUserId}`;
  } finally {
    await sql.end();
  }
}
