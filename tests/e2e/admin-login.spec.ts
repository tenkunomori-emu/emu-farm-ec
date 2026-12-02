import { expect, test } from "@playwright/test";

import { createMember, createStaff } from "../support/account-fixtures";
import { createTestSupabase } from "../support/supabase";

// 管理者のログイン(SCR-044)、2段階認証の確認(SCR-025)、管理者の画面の最初の画面(SCR-046)を、
// 本番と同じビルドで、画面から確かめる(基本設計書の TST-003)。
// 管理者は、スタッフで作る。オーナーは1人だけのため、ほかのテストと同時に動くテストでは作らない(TST-023)。
// ここでは、2段階目を終える前は管理者の画面を開けないことまでを確かめる(AUTH-013、AUTH-023)。
// 手段の登録と、コードでのログインは、tests/e2e/second-factor.spec.ts で確かめる。

const password = "correct-horse-battery";

test("管理者は、管理者の入口でパスワードを確かめると2段階認証の確認へ移り、管理者の画面は開けず、ログアウトできる(FR-146、AUTH-013、AUTH-023)", async ({
  page,
}) => {
  const staff = await createStaff(createTestSupabase(), { password });

  await page.goto("/admin/login");
  await page.getByLabel("メールアドレス").fill(staff.email);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログインする" }).click();

  await expect(page).toHaveURL(/\/second-factor$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "2段階認証の確認" }),
  ).toBeVisible();
  // 手段のない管理者には、手段を登録するためのリンクを送ったことを示す(FR-248)。
  await expect(
    page.getByText("認証アプリを登録するためのリンクを送りました"),
  ).toBeVisible();

  // ログインの途中では、管理者の画面を開けず、2段階認証の確認へ戻る。
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/second-factor$/);

  await page.getByRole("button", { name: "ログアウトする" }).click();
  await expect(page).toHaveURL(/\/admin\/login$/);

  // ログアウトしたあとは、管理者の入口へ移る。
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/login$/);
});

test("会員は、管理者の入口からログインできず、パスワードの間違いと同じ表示になる(FR-146、AUTH-012)", async ({
  page,
}) => {
  const member = await createMember(createTestSupabase(), { password });

  await page.goto("/admin/login");
  await page.getByLabel("メールアドレス").fill(member.email);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログインする" }).click();

  await expect(
    page.getByText("メールアドレスかパスワードが正しくありません。"),
  ).toBeVisible();
  await expect(page.getByLabel("メールアドレス")).toHaveValue(member.email);
  await expect(page).toHaveURL(/\/admin\/login$/);
});

test("管理者の入口には、購入者の見出しを出さず、パスワードの再設定の申し込みから管理者の入口へ戻れる(AUTH-008、SCR-026)", async ({
  page,
}) => {
  await page.goto("/admin/login");
  await expect(page.getByRole("link", { name: "アカウント" })).toHaveCount(0);

  await page.getByRole("link", { name: "パスワードを忘れたとき" }).click();
  await expect(page).toHaveURL(/\/password-reset\?from=admin$/);
  await expect(
    page.getByRole("link", { name: "ログインのページへ戻る" }),
  ).toHaveAttribute("href", "/admin/login");
});
