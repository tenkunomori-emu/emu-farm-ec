import { expect, test } from "@playwright/test";

// 会員の登録の申し込み(SCR-022)を、本番と同じビルドで、画面から確かめる(基本設計書の TST-003)。
// メールの中身は読まず、メールのリンクを開く流れは扱わない(TST-021)。
// 宛先は、Resend のテスト用の宛先にする。CI では、送ってよい宛先(MAIL_ALLOWED_RECIPIENTS)に、この宛先だけを置く(OPS-011)。
const email = "delivered+e2e-signup@resend.dev";

test("入力が正しければ、「確認のメールを送りました。」を示す(FR-139、FR-142)", async ({
  page,
}) => {
  await page.goto("/signup");

  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill("correct-horse-battery");
  await page
    .getByRole("checkbox", { name: "利用規約とプライバシーポリシーに同意する" })
    .check();
  await page.getByRole("button", { name: "登録を申し込む" }).click();

  await expect(page.getByRole("status")).toContainText(
    "確認のメールを送りました。",
  );
});

test("入力に誤りがあれば、誤りの文を示し、入れた値を残す(FR-212)", async ({
  page,
}) => {
  await page.goto("/signup");

  await page.getByLabel("メールアドレス").fill("not-an-email");
  await page.getByLabel("パスワード").fill("short");
  await page.getByRole("button", { name: "登録を申し込む" }).click();

  await expect(
    page.getByText("メールアドレスの形が正しくありません。"),
  ).toBeVisible();
  await expect(page.getByText("パスワードが短すぎます。")).toBeVisible();
  await expect(
    page.getByText("利用規約とプライバシーポリシーに同意してください。"),
  ).toBeVisible();
  await expect(page.getByLabel("メールアドレス")).toHaveValue("not-an-email");
  await expect(page.getByRole("status")).toHaveCount(0);
});
