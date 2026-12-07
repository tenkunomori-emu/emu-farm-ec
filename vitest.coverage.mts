import type { CoverageOptions } from "vitest/node";

// テストのカバレッジの設定。単体テスト(vitest.config.mts)と結合テスト(vitest.integration.config.mts)で同じものを使う。
// 測るのは、コマンドで --coverage.enabled を付けたときだけである(CONTRIBUTING.md の「テストのカバレッジ」)。
export const coverage: CoverageOptions = {
  provider: "v8",
  // テストが1つも読み込まないファイルも、一覧に出す。
  include: ["src/**/*.{ts,tsx}"],
  exclude: [
    "src/**/*.test.{ts,tsx}",
    // Supabase CLI が作るデータベースの型。
    "src/lib/supabase/database.types.ts",
  ],
  // text は、ログに出す一覧。html は、分岐ごとに色で見るページ。json は、通っていない分岐の場所を読むためのもの。
  reporter: ["text", "html", "json"],
};
