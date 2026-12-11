import { randomUUID } from "node:crypto";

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

// 公開してよい鍵だけのクライアント(ログインしていない人の立場)。データの口に出していないスキーマを呼べないことを確かめるため、
// データベースの型を付けない(型には、データの口に出す public のスキーマしかない)。
export function createTestAnonClient(): SupabaseClient {
  return createClient(
    requireLocalUrl("SUPABASE_URL"),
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

// 会員の、保存した送り先の住所の数を数える。送り先の住所の表は、その会員だけが読める決まりで、シークレットキーには
// 権限がない(「読み書きできる範囲」の「会員のもの」)。テストのために権限を足さず、データベースに直接接続して読む。
export async function countMemberAddresses(memberId: string): Promise<number> {
  const sql = postgres(requireLocalUrl("TEST_DATABASE_URL"), {
    max: 1,
    onnotice: () => {},
  });
  try {
    const [row] = await sql<{ count: number }[]>`
      select count(*)::integer as count from public.member_addresses where member_id = ${memberId}
    `;
    return row.count;
  } finally {
    await sql.end();
  }
}

// データベースに直接つなぐ接続を、1つ開く。同時に起きる書き込みを、2つの接続で確かめるために使う(TST-005)。
// 使い終わったら、end() で閉じる。
export function openTestDatabase(): postgres.Sql {
  return postgres(requireLocalUrl("TEST_DATABASE_URL"), {
    max: 1,
    onnotice: () => {},
  });
}

// その接続(pid)が、ほかの書き込みのロックを待つまで待つ。待たないまま timeoutMs を過ぎたら、誤りにする。
export async function waitUntilLockWaiting(
  sql: postgres.Sql,
  pid: number,
  timeoutMs = 5_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql<{ waiting: boolean }[]>`
      select exists (
        select 1 from pg_stat_activity where pid = ${pid} and wait_event_type = 'Lock'
      ) as waiting
    `;
    if (row.waiting) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(
    `接続 ${pid} は、${timeoutMs}ms のうちにロックを待たなかった`,
  );
}

// resetDatabase が消さない表。運賃表は、マイグレーションで入れ、ない状態を作らない決まりのためである(ENT-010)。
// 運賃表を取り込むテストは、終わりにもとの運賃表に戻す。
const KEPT_TABLES = [
  "shipping_rate_table",
  "shipping_rates",
  "shipping_intra_prefecture_rates",
  "shipping_cool_fees",
];

// ローカルの Supabase の記録を、すべて消す(KEPT_TABLES の表を除く)。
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
          and tablename::text <> all (${KEPT_TABLES}::text[])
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

// ログインの状態(ENT-030)を、Supabase の認証のログインの状態と一緒に作る。ログインの途中の期限(AUTH-023)を、
// 時間がたつのを待たずに確かめるためである(TST-025)。Supabase の認証のログインの回数の制限(supabase/config.toml の
// token_refresh)を使わないよう、ログインはせず、データベースに直接接続して作る。作ったログインの状態の ID を返す。
// 2段階目を終えたログインの状態は、secondFactorVerifiedAt と、Supabase の認証のログインの状態の aal(aal2)を渡して作る。
export async function insertLoginSession(
  authUserId: string,
  options: {
    createdAt: Date;
    secondFactorVerifiedAt?: Date | null;
    aal?: "aal1" | "aal2";
  },
): Promise<string> {
  const sessionId = randomUUID();
  const sql = postgres(requireLocalUrl("TEST_DATABASE_URL"), {
    max: 1,
    onnotice: () => {},
  });
  try {
    await sql.begin(async (tx) => {
      await tx`insert into auth.sessions (id, user_id, aal) values (${sessionId}, ${authUserId}, ${options.aal ?? null})`;
      await tx`
        insert into public.login_sessions (session_id, auth_user_id, second_factor_verified_at, created_at)
        values (${sessionId}, ${authUserId}, ${options.secondFactorVerifiedAt ?? null}, ${options.createdAt})
      `;
    });
  } finally {
    await sql.end();
  }
  return sessionId;
}

// ログインの状態の記録(ENT-030)の、確かめ直した日時を変える。確かめ直しから10分の枠(FR-251)を、時間がたつのを待たずに
// 確かめるためである(TST-025)。サイトの役割には、この表を書き換える権限がないため、データベースに直接接続して変える。
export async function setReauthenticatedAt(
  sessionId: string,
  reauthenticatedAt: Date,
): Promise<void> {
  const sql = postgres(requireLocalUrl("TEST_DATABASE_URL"), {
    max: 1,
    onnotice: () => {},
  });
  try {
    await sql`update public.login_sessions set reauthenticated_at = ${reauthenticatedAt} where session_id = ${sessionId}`;
  } finally {
    await sql.end();
  }
}
