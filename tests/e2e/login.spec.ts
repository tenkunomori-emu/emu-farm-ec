import { expect, test } from "@playwright/test";

import { createMember, uniqueEmail } from "../support/account-fixtures";
import { createTestSupabase } from "../support/supabase";

// ログインとログアウト(SCR-024、SCR-029)を、本番と同じビルドで、画面から確かめる(基本設計書の TST-003)。
// 会員は、テストの中で、ローカルの Supabase に作る(TST-023)。メールのリンクを開く流れは扱わない(TST-021)。
// 「登録を完了する」の前にログインできないことは、結合テスト(tests/integration/member-registration.test.ts)で確かめる。

const password = "correct-horse-battery";

test("ログインしていないと、注文の履歴からログインのページへ移り、ログインすると注文の履歴へ戻り、ログアウトできる(FR-145、AUTH-031)", async ({
  page,
}) => {
  const member = await createMember(createTestSupabase(), {
    email: uniqueEmail(),
    password,
  });

  await page.goto("/account/orders");
  await expect(page).toHaveURL(/\/login\?next=%2Faccount%2Forders$/);

  await page.getByLabel("メールアドレス").fill(member.email);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログインする" }).click();

  await expect(page).toHaveURL(/\/account\/orders$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "注文の履歴" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "ログアウトする" }).click();
  await expect(page).toHaveURL(/\/$/);

  // ログアウトしたあとは、もう一度、ログインのページへ移る。
  await page.goto("/account/orders");
  await expect(page).toHaveURL(/\/login\?next=%2Faccount%2Forders$/);
});

test("パスワードが違うと、ログインできず、誤りの文を示し、メールアドレスを残す(AUTH-012)", async ({
  page,
}) => {
  const member = await createMember(createTestSupabase(), {
    email: uniqueEmail(),
    password,
  });

  await page.goto("/login");
  await page.getByLabel("メールアドレス").fill(member.email);
  await page.getByLabel("パスワード").fill("wrong-password");
  await page.getByRole("button", { name: "ログインする" }).click();

  await expect(
    page.getByText("メールアドレスかパスワードが正しくありません。"),
  ).toBeVisible();
  await expect(page.getByLabel("メールアドレス")).toHaveValue(member.email);
  await expect(page).toHaveURL(/\/login$/);
});

test("パスワードの欄は、「表示する」で文字を見せ、「隠す」で戻す", async ({
  page,
}) => {
  await page.goto("/login");
  const passwordInput = page.getByLabel("パスワード");

  await expect(passwordInput).toHaveAttribute("type", "password");
  // ボタンは、画面のスクリプトが動いてから働く。動く前に押したときは、押し直す。
  await expect(async () => {
    await page.getByRole("button", { name: "表示する" }).click();
    await expect(passwordInput).toHaveAttribute("type", "text", {
      timeout: 1_000,
    });
  }).toPass();
  await page.getByRole("button", { name: "隠す" }).click();
  await expect(passwordInput).toHaveAttribute("type", "password");
});
