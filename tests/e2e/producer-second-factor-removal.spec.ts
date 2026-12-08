import { expect, type Page, test } from "@playwright/test";

import { type Admin, createStaff } from "../support/account-fixtures";
import { enrollFirstFactor, logInAsMember } from "../support/e2e-member";
import { createProducer } from "../support/producer-fixtures";
import { createTestSupabase } from "../support/supabase";

// 管理者が、生産者の詳細(SCR-048)から、生産者の2段階認証の手段の登録をすべて消す流れを、本番と同じビルドで、
// 画面から確かめる(基本設計書の TST-003。FR-234、FR-236、FR-245、FR-247、FR-254)。
// 管理者は、スタッフで作る(TST-023)。生産者は、別のブラウザーでログインする。

test.use({ actionTimeout: 10_000 });

const password = "correct-horse-battery";

const removeLink = "2段階認証の手段の登録をすべて消す";
const removeButton = "手段の登録をすべて消す";

// 文で探すときは、表示しているページの main の中だけを探す。Next.js(Cache Components)は、画面の中で移ったときに、
// 前のページを隠したまま残すため、ページ全体から文で探すと、隠れた前のページの文も見つかる。
function visibleMain(page: Page) {
  return page.getByRole("main");
}

// 管理者の入口でログインし、手段を登録するためのリンクから最初の手段を登録して、2段階目を終える。
async function signInAsAdmin(page: Page, admin: Admin): Promise<void> {
  await page.goto("/admin/login");
  await page.getByLabel("メールアドレス").fill(admin.email);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログインする" }).click();
  await expect(page).toHaveURL(/\/second-factor$/);
  await enrollFirstFactor(page, admin.email);
  await page.getByRole("link", { name: "サイトに戻る" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

// 生産者が、会員の入口でログインし、手段を登録するためのリンクから手段を登録して、生産者の画面を開く。
async function signInAsProducer(page: Page, email: string): Promise<void> {
  await logInAsMember(page, email, password);
  await expect(page).toHaveURL(/\/second-factor(\?|$)/);
  await enrollFirstFactor(page, email);
  await page.goto("/producer");
  await expect(
    page.getByRole("heading", { level: 1, name: "生産者の画面" }),
  ).toBeVisible();
}

test("スタッフが、生産者の2段階認証の手段の登録をすべて消すと、消した記録が残り、生産者は次の操作でログインを求められ、もう一度ログインして手段を登録できる(FR-234、FR-236、FR-245、FR-247、FR-254)", async ({
  page,
  browser,
}) => {
  const db = createTestSupabase();
  const staff = await createStaff(db, { password });
  const producer = await createProducer(db, { password });

  const producerContext = await browser.newContext();
  const producerPage = await producerContext.newPage();
  await signInAsProducer(producerPage, producer.email);

  await signInAsAdmin(page, staff);
  await page.goto(`/admin/producers/${producer.producerId}`);
  await expect(
    visibleMain(page).getByText("手段の登録を消した記録はありません。"),
  ).toBeVisible();

  // 確かめのページを開いただけでは、何も消えない。消さずに、生産者の詳細に戻れる。
  await page.getByRole("link", { name: removeLink, exact: true }).click();
  await expect(page).toHaveURL(
    new RegExp(
      `/admin/producers/${producer.producerId}/second-factors/remove$`,
    ),
  );
  await expect(
    page.getByRole("definition").filter({ hasText: producer.email }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "消さずに、生産者の詳細に戻る" })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/producers/${producer.producerId}$`),
  );
  await producerPage.reload();
  await expect(
    producerPage.getByRole("heading", { level: 1, name: "生産者の画面" }),
  ).toBeVisible();

  // 確かめのページで押すと、手段の登録をすべて消し、消した記録が、操作した管理者とともに出る(FR-234、FR-254)。
  await page.getByRole("link", { name: removeLink, exact: true }).click();
  await page.getByRole("button", { name: removeButton, exact: true }).click();
  await expect(page).toHaveURL(/\?result=second_factors_removed$/);
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "2段階認証の手段の登録をすべて消し" }),
  ).toBeVisible();
  await expect(
    visibleMain(page).getByText(`操作した管理者: ${staff.email}`),
  ).toBeVisible();

  // 本人への削除の知らせが、1件記録される(FR-228)。
  const notifications = await db
    .from("sent_notifications")
    .select("id")
    .eq("kind", "second_factor_all_removed")
    .eq("recipient_member_id", producer.memberId);
  expect(notifications.error).toBeNull();
  expect(notifications.data).toHaveLength(1);

  // 生産者がログインしていた画面では、次の操作で、ログインを求められる(FR-245)。
  await producerPage.goto("/producer");
  await expect(producerPage).toHaveURL(/\/login(\?|$)/);

  // もう一度消そうとしても、消す手段がないと示し、記録は増えない。
  await page.getByRole("link", { name: removeLink, exact: true }).click();
  await page.getByRole("button", { name: removeButton, exact: true }).click();
  await expect(page).toHaveURL(/\?result=no_second_factors$/);
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "確認済みの2段階認証の手段がないため" }),
  ).toBeVisible();
  await expect(
    visibleMain(page).getByText(`操作した管理者: ${staff.email}`),
  ).toHaveCount(1);

  // 生産者は、もう一度ログインすると、手段の登録を求められ、登録し直して、生産者の画面を開ける(FR-236、FR-247)。
  await signInAsProducer(producerPage, producer.email);
  await producerContext.close();
});

test("役割が外れた生産者と、記録にない生産者では、手段の登録を消す入口もボタンも出ない(FR-234)", async ({
  page,
}) => {
  const db = createTestSupabase();
  const staff = await createStaff(db, { password });
  const removed = await createProducer(db, { removed: true });
  await signInAsAdmin(page, staff);

  await page.goto(`/admin/producers/${removed.producerId}`);
  await expect(
    visibleMain(page).getByText(
      "役割が外れた生産者の、2段階認証の手段の登録は消せません。",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: removeLink, exact: true }),
  ).toHaveCount(0);

  // 確かめのページを直接開いても、消すボタンは出ない。
  await page.goto(
    `/admin/producers/${removed.producerId}/second-factors/remove`,
  );
  await expect(
    page.getByRole("alert").filter({
      hasText: "役割が外れた生産者の、2段階認証の手段の登録は消せません。",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: removeButton, exact: true }),
  ).toHaveCount(0);

  await page.goto(
    "/admin/producers/00000000-0000-4000-8000-000000000000/second-factors/remove",
  );
  await expect(
    page.getByRole("alert").filter({ hasText: "この生産者は見つかりません。" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: removeButton, exact: true }),
  ).toHaveCount(0);
});

test("ログインしていない人は、手段の登録を消す確かめのページを開けず、管理者の入口へ移る(AUTH-008)", async ({
  page,
}) => {
  const db = createTestSupabase();
  const producer = await createProducer(db);
  await page.goto(
    `/admin/producers/${producer.producerId}/second-factors/remove`,
  );
  await expect(page).toHaveURL(/\/admin\/login$/);
});
