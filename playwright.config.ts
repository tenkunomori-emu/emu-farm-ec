import { existsSync } from "node:fs";

import { defineConfig, devices } from "@playwright/test";

// 手元では、.env.local の値を読む。テストが、ローカルの Supabase の記録を読むためである(tests/e2e/signup.spec.ts)。
// CI には .env.local がなく、ワークフローが環境変数を渡す。
if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

const isCI = !!process.env.CI;

export default defineConfig({
  testDir: "tests/e2e",
  forbidOnly: isCI,
  retries: 0,
  reporter: isCI ? "github" : "list",
  use: {
    baseURL: "http://localhost:3000",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      testIgnore: /\.serial\.spec\.ts$/,
    },
    {
      // すべての記録を扱うテスト(オーナーを作るテストなど)。ほかのテストが終わってから動かす(TST-023)。
      // このプロジェクトのファイルどうしは同時に動くことがあるため、1つのファイルにまとめる(CONTRIBUTING.md の「フォルダの決まり」)。
      name: "chromium-serial",
      use: { ...devices["Desktop Chrome"] },
      testMatch: /\.serial\.spec\.ts$/,
      dependencies: ["chromium"],
    },
  ],
  // 本番と同じビルドで動かす(理由は、ADR-0014 の 2026-11-29 の「更新」)。CI では、前のステップでビルドする
  webServer: {
    command: isCI ? "npm run start" : "npm run build && npm run start",
    url: "http://localhost:3000",
    // 起動中のサーバー(next dev など)は使わない。3000 番が使われているときは、エラーで止まる
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
