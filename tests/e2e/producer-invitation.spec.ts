import { expect, type Page, test } from "@playwright/test";

import { createLinkToken } from "@/modules/account/link-token";

import { createStaff, uniqueEmail } from "../support/account-fixtures";
import { createTestSupabase } from "../support/supabase";
import { totpCode } from "../support/totp";

// 生産者の一覧(SCR-047)から、生産者の招待を送り、送り直し、取り消す流れを、本番と同じビルドで、画面から確かめる
// (基本設計書の TST-003。FR-001、FR-004、FR-219、FR-230、FR-231)。メールの中身は読まない(TST-021)。
// 管理者は、スタッフで作る。オーナーは1人だけのため、ほかのテストと同時に動くテストでは作らない(TST-023)。
// 2段階目は、最初の手段を登録して終える(tests/e2e/second-factor.spec.ts と同じ手順)。

const password = "correct-horse-battery";

test.use({ actionTimeout: 10_000 });

function linkTokenSecret(): string {
  const secret = process.env.LINK_TOKEN_SECRET;
  if (!secret) {
    throw new Error("環境変数 LINK_TOKEN_SECRET が設定されていません");
  }
  return secret;
}

// スタッフを作り、管理者の入口でログインし、手段を登録するためのリンクから最初の手段を登録して、2段階目を終える。
// 終えたあとは、管理者の画面(SCR-046)にいる。
async function signInAsStaff(page: Page): Promise<string> {
  const db = createTestSupabase();
  const staff = await createStaff(db, { password });
  await page.goto("/admin/login");
  await page.getByLabel("メールアドレス").fill(staff.email);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログインする" }).click();
  await expect(page).toHaveURL(/\/second-factor$/);

  const { data, error } = await db
    .from("expiring_links")
    .select("id")
    .eq("purpose", "second_factor_enrollment")
    .eq("auth_user_id", staff.authUserId)
    .is("used_at", null)
    .is("revoked_at", null)
    .single();
  if (error) {
    throw error;
  }
  await page.goto(
    `/second-factor/methods?token=${createLinkToken(linkTokenSecret(), data.id)}`,
  );
  await page.getByRole("button", { name: "登録を始める" }).click();
  const secret = (await page.locator("code").textContent())?.trim() ?? "";
  await page
    .getByLabel("認証アプリに表示された6桁のコード")
    .fill(totpCode(secret));
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page).toHaveURL(/\/second-factor\/methods$/);
  await page.getByRole("link", { name: "サイトに戻る" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  return staff.email;
}

test("生産者の一覧から招待を送り、送り直し、取り消す(FR-001、FR-004、FR-219、FR-230、FR-231)", async ({
  page,
}) => {
  const staffEmail = await signInAsStaff(page);
  await page.getByRole("link", { name: "生産者の一覧" }).click();
  await expect(page).toHaveURL(/\/admin\/producers$/);
  await expect(
    page.getByText("まだ受けられていない招待はありません。"),
  ).toBeVisible();

  const emailInput = page.getByRole("textbox", {
    name: "招待するメールアドレス",
  });
  const sendButton = page.getByRole("button", { name: "招待を送る" });

  // 形の正しくないメールアドレスと、管理者のアカウントのメールアドレスには、送らない(FR-004)。
  await emailInput.fill("not-an-email");
  await sendButton.click();
  await expect(
    page.getByText("メールアドレスの形が正しくありません。"),
  ).toBeVisible();
  await emailInput.fill(staffEmail);
  await sendButton.click();
  await expect(
    page.getByText(
      "このメールアドレスは、管理者のアカウントに使われているため、招待を送れません。",
    ),
  ).toBeVisible();
  await expect(emailInput).toHaveValue(staffEmail);

  // 招待を送ると、一覧に出る(FR-001、FR-230)。
  const invitee = uniqueEmail();
  await emailInput.fill(invitee);
  await sendButton.click();
  await expect(page).toHaveURL(/\/admin\/producers\?result=sent$/);
  await expect(page.getByText("生産者の招待を送りました。")).toBeVisible();
  const item = page.getByRole("listitem", { name: invitee });
  await expect(item).toBeVisible();

  // 送り直しても、招待は1つのままである(FR-219)。
  await item.getByRole("button", { name: "送り直す" }).click();
  await expect(page.getByText("生産者の招待を送りました。")).toBeVisible();
  await expect(page.getByRole("listitem", { name: invitee })).toHaveCount(1);

  // 取り消すと、一覧から消える(FR-231)。
  await page
    .getByRole("listitem", { name: invitee })
    .getByRole("button", { name: "取り消す" })
    .click();
  await expect(page).toHaveURL(/\/admin\/producers\?result=cancelled$/);
  await expect(page.getByText("招待を取り消しました。")).toBeVisible();
  await expect(page.getByRole("listitem", { name: invitee })).toHaveCount(0);
});

test("ログインしていない人は、生産者の一覧を開けず、管理者の入口へ移る(AUTH-008)", async ({
  page,
}) => {
  await page.goto("/admin/producers");
  await expect(page).toHaveURL(/\/admin\/login$/);
});
