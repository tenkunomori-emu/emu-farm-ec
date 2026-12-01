import { randomBytes } from "node:crypto";

import { expect, test } from "@playwright/test";

import { loginThrottleKey, toByteaHex } from "@/modules/account/login-throttle";

import { createMember, uniqueEmail } from "../support/account-fixtures";
import { createTestSupabase } from "../support/supabase";

// パスワードの再設定(SCR-026、SCR-027)と、ログインの制限(AUTH-026)を、本番と同じビルドで、画面から確かめる(TST-003)。
// メールのリンクを開く流れは扱わない(TST-021)。リンクの働きは、結合テスト(tests/integration/password-reset.test.ts)で確かめる。
// 間違いが10回続いた状態は、記録を直接作る。Supabase の認証の、送り元ごとのログインの回数の制限に当たらないようにするためである。

const password = "correct-horse-battery";

test("ログインのページの「パスワードを忘れたとき」から申し込むと、登録されているかによらず、同じ表示になる(FR-149、FR-152)", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByRole("link", { name: "パスワードを忘れたとき" }).click();
  await expect(page).toHaveURL(/\/password-reset$/);

  // 登録されていないメールアドレスで申し込む。メールは出ない。
  // Next.js は、前に開いたログインのページを、見えない状態で残す。見えている入力欄だけを選ぶため、役割で探す。
  await page
    .getByRole("textbox", { name: "メールアドレス" })
    .fill(uniqueEmail());
  await page.getByRole("button", { name: "再設定のメールを送る" }).click();

  await expect(page.getByText("再設定のメールを送りました。")).toBeVisible();
});

test("使えないリンクで開くと、フォームを出さず、申し込み直しへ案内する", async ({
  page,
}) => {
  await page.goto(
    `/password-reset/confirm?token=${randomBytes(32).toString("base64url")}`,
  );

  await expect(page.getByText("このリンクは使えません。")).toBeVisible();
  await expect(page.getByLabel("新しいパスワード")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "パスワードの再設定へ" }),
  ).toBeVisible();
});

test("パスワードの間違いが10回続いたメールアドレスは、正しいパスワードでもログインできず、再設定を案内する(AUTH-026)", async ({
  page,
}) => {
  const secret = process.env.LINK_TOKEN_SECRET;
  if (!secret) {
    throw new Error("環境変数 LINK_TOKEN_SECRET が設定されていません");
  }
  const db = createTestSupabase();
  const member = await createMember(db, { email: uniqueEmail(), password });
  const { error } = await db.from("login_throttles").upsert({
    email_key: toByteaHex(loginThrottleKey(secret, member.email)),
    password_failures: 10,
    last_password_failure_at: new Date().toISOString(),
  });
  if (error) {
    throw error;
  }

  await page.goto("/login");
  await page.getByLabel("メールアドレス").fill(member.email);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログインする" }).click();

  await expect(
    page.getByText(
      "パスワードの間違いが続いたため、このメールアドレスでのログインを30分止めています。",
      { exact: false },
    ),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});
