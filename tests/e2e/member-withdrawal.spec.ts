import { expect, test } from "@playwright/test";

import { createMember, uniqueEmail } from "../support/account-fixtures";
import { clickAccountInHeader } from "../support/e2e-member";
import { createTestSupabase } from "../support/supabase";

// 会員の退会(SCR-031。FR-157、FR-161、AUTH-045)を、本番と同じビルドで、画面から確かめる(基本設計書の TST-003)。
// 会員は、テストの中で、ローカルの Supabase に作る(TST-023)。

const password = "correct-horse-battery";

// Next.js は、前に開いたページ(ログイン)を見えない状態で残すため、パスワードの欄は、見えているものだけを探す。
test.use({ actionTimeout: 10_000 });

test("パスワードを入れ直して退会すると、完了のページが出て、そのあとはログインできない(FR-157、FR-161、AUTH-045)", async ({
  page,
}) => {
  const member = await createMember(createTestSupabase(), {
    email: uniqueEmail(),
    password,
  });

  await page.goto("/account/withdraw");
  await expect(page).toHaveURL(/\/login\?next=%2Faccount%2Fwithdraw$/);
  await page.getByLabel("メールアドレス").fill(member.email);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログインする" }).click();
  await expect(page).toHaveURL(/\/account\/withdraw$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "退会" }),
  ).toBeVisible();

  const passwordInput = page
    .getByLabel("パスワード", { exact: true })
    .filter({ visible: true });

  // パスワードが違うと、退会しない。
  await passwordInput.fill("wrong-password");
  await page.getByRole("button", { name: "退会する" }).click();
  await expect(page.getByText("パスワードが正しくありません。")).toBeVisible();
  await expect(page).toHaveURL(/\/account\/withdraw$/);

  await passwordInput.fill(password);
  await page.getByRole("button", { name: "退会する" }).click();
  await expect(page).toHaveURL(/\/account\/withdraw\/done$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "退会しました" }),
  ).toBeVisible();

  // 退会したあとに、ヘッダーの「アカウント」を押すと、ログインしていたときの注文の履歴ではなく、
  // ログインのページが出る(Issue #286)。同じメールアドレスとパスワードでは、ログインできない。
  await clickAccountInHeader(page);
  await expect(
    page.getByRole("heading", { level: 1, name: "ログイン" }),
  ).toBeVisible();
  await page.getByLabel("メールアドレス").fill(member.email);
  await page
    .getByLabel("パスワード", { exact: true })
    .filter({ visible: true })
    .fill(password);
  await page.getByRole("button", { name: "ログインする" }).click();
  await expect(
    page.getByText("メールアドレスかパスワードが正しくありません。"),
  ).toBeVisible();
});
