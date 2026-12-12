// ミューテーションテストの設定(CONTRIBUTING.md の「ミューテーションテスト」)。
// コードを1か所ずつ壊して単体テストを動かし、テストが失敗しなかった箇所の一覧を作る。

// 壊すファイル。ワークフローは、モジュールごとに STRYKER_MUTATE で渡す(.github/workflows/mutation.yml)。
// 画面(.tsx)は、単体テストがなく E2E テストで確かめるため、対象にしない。
const mutate = (process.env.STRYKER_MUTATE ?? "src/**/*.ts").split(",");

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
const config = {
  testRunner: "vitest",
  vitest: {
    configFile: "vitest.config.mts",
    // 壊したファイルを読み込むテスト(読み込みをたどった先を含む)だけを動かす。
    // false にすると、すべてのテストを動かし、関係のないテストの失敗で全体が止まる。
    related: true,
  },
  mutate: [
    ...mutate,
    "!src/**/*.test.ts",
    // Supabase CLI が作るデータベースの型。
    "!src/lib/supabase/database.types.ts",
  ],
  // 単体テストは1つのデータベースを共有し、表の記録を消して使う(TST-004)。同時に動かさない。
  concurrency: 1,
  // 最初にすべての関係するテストを1回動かす時間の上限。データベースを使うテストがあるため、既定の5分から延ばす。
  dryRunTimeoutMinutes: 30,
  // 結合テスト(Stripe のサンドボックスを呼ぶ)は、壊すたびに Stripe を呼ぶため、対象にしない。
  // スコアで失敗させない(thresholds.break は既定の null)。一覧は、テストの抜けを見つけるために使う。
  reporters: ["html", "json", "clear-text", "progress"],
  htmlReporter: { fileName: "reports/mutation/mutation.html" },
  jsonReporter: { fileName: "reports/mutation/mutation.json" },
  // ログには、テストが失敗しなかった箇所と、ファイルごとの表だけを出す。
  clearTextReporter: { logTests: false },
};

export default config;
