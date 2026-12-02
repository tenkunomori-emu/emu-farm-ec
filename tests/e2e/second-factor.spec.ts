import { expect, type Page, test } from "@playwright/test";

import { createLinkToken } from "@/modules/account/link-token";

import { createStaff } from "../support/account-fixtures";
import { createTestSupabase } from "../support/supabase";
import { totpCode, wrongTotpCode } from "../support/totp";

// 2段階認証の確認(SCR-025)と、最初の手段の登録(SCR-028)を、本番と同じビルドで、画面から確かめる(基本設計書の TST-003)。
// メールの中身は読まない(TST-021)。手段を登録するためのリンクは、データベースの記録から作り直す(link-token.ts)。
// 認証アプリの代わりに、テストの道具(tests/support/totp.ts)でコードを作る。
// 管理者は、スタッフで作る。オーナーは1人だけのため、ほかのテストと同時に動くテストでは作らない(TST-023)。

const password = "correct-horse-battery";

function linkTokenSecret(): string {
  const secret = process.env.LINK_TOKEN_SECRET;
  if (!secret) {
    throw new Error("環境変数 LINK_TOKEN_SECRET が設定されていません");
  }
  return secret;
}

// その人の、使える手段の登録のリンクの URL。
async function enrollmentUrl(authUserId: string): Promise<string> {
  const { data, error } = await createTestSupabase()
    .from("expiring_links")
    .select("id")
    .eq("purpose", "second_factor_enrollment")
    .eq("auth_user_id", authUserId)
    .is("used_at", null)
    .is("revoked_at", null)
    .single();
  if (error) {
    throw error;
  }
  return `/second-factor/methods?token=${createLinkToken(linkTokenSecret(), data.id)}`;
}

async function logInAsAdmin(page: Page, email: string): Promise<void> {
  await page.goto("/admin/login");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログインする" }).click();
  await expect(page).toHaveURL(/\/second-factor$/);
}

test("手段のない管理者は、リンクを開いて認証アプリを登録すると、2つ目の登録を勧められ、管理者の画面に入れ、次からはコードでログインできる(FR-147、FR-227、FR-236、FR-247)", async ({
  page,
}) => {
  const staff = await createStaff(createTestSupabase(), { password });

  await logInAsAdmin(page, staff.email);
  await expect(
    page.getByText("認証アプリを登録するためのリンクを送りました"),
  ).toBeVisible();

  // パスワードを入れた画面で、リンクを開く。リンクを開いただけでは、QR コードを作らない(AUTH-017)。
  await page.goto(await enrollmentUrl(staff.authUserId));
  await expect(
    page.getByRole("heading", { level: 1, name: "2段階認証の手段" }),
  ).toBeVisible();
  await expect(page.locator("code")).toHaveCount(0);
  await page.getByRole("button", { name: "登録を始める" }).click();

  // QR コードと、読めないときに手で入れる文字を示す(SCR-004)。
  await expect(
    page.getByRole("img", { name: "認証アプリに読み取らせる QR コード" }),
  ).toBeVisible();
  const secret = (await page.locator("code").textContent())?.trim() ?? "";
  expect(secret).toMatch(/^[A-Z2-7]+=*$/);

  const codeInput = page.getByLabel("認証アプリに表示された6桁のコード");
  await codeInput.fill(wrongTotpCode(secret));
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByText("コードが正しくありません。")).toBeVisible();

  await codeInput.fill(totpCode(secret));
  await page.getByRole("button", { name: "登録する" }).click();

  // 登録を終えると、手段の一覧へ移り、2つ目の手段の登録を勧める(FR-227、SCR-004)。
  await expect(page).toHaveURL(/\/second-factor\/methods$/);
  await expect(
    page.getByText(
      "2つ目の手段(別のスマートフォンやタブレットの認証アプリ)の登録をおすすめします。",
    ),
  ).toBeVisible();
  await page.getByRole("link", { name: "サイトに戻る" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "管理者の画面" }),
  ).toBeVisible();

  // ログアウトして、もう一度ログインすると、コードを求める(FR-147)。
  await page.getByRole("button", { name: "ログアウトする" }).click();
  await expect(page).toHaveURL(/\/admin\/login$/);
  await logInAsAdmin(page, staff.email);
  await page
    .getByLabel("認証アプリに表示されている6桁のコード")
    .fill(totpCode(secret));
  await page.getByRole("button", { name: "確認する" }).click();
  await expect(page).toHaveURL(/\/admin$/);
});

test("パスワードを入れた端末と別の端末でリンクを開くと、パスワードを求め、そのあとに登録できる(FR-247、FR-248)", async ({
  page,
  browser,
}) => {
  const staff = await createStaff(createTestSupabase(), { password });
  await logInAsAdmin(page, staff.email);
  const url = await enrollmentUrl(staff.authUserId);

  // 別の端末(Cookie を持たないブラウザ)で、リンクを開く。
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await otherPage.goto(url);
  await expect(
    otherPage.getByRole("button", { name: "登録を始める" }),
  ).toHaveCount(0);
  await otherPage.getByLabel("メールアドレス").fill(staff.email);
  await otherPage.getByLabel("パスワード").fill(password);
  await otherPage.getByRole("button", { name: "次へ" }).click();

  // 開いたリンクのまま、登録に進める。新しいリンクは送らないため、同じリンクが使える(FR-248)。
  await expect(
    otherPage.getByRole("button", { name: "登録を始める" }),
  ).toBeVisible();
  expect(
    new URL(otherPage.url()).pathname + new URL(otherPage.url()).search,
  ).toBe(url);
  expect(await enrollmentUrl(staff.authUserId)).toBe(url);
  await other.close();
});

test("使えないリンクを開くと、使えないことを示し、ログインのページへのリンクは置かない(SCR-044)", async ({
  page,
}) => {
  await page.goto(`/second-factor/methods?token=${"x".repeat(43)}`);

  await expect(page.getByText("このリンクは使えません。")).toBeVisible();
  await expect(page.getByRole("link")).toHaveCount(0);
});
