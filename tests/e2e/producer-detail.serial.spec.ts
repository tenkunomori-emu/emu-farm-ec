import { expect, type Page, test } from "@playwright/test";

import {
  type Admin,
  createStaff,
  replaceOwner,
} from "../support/account-fixtures";
import { enrollFirstFactor } from "../support/e2e-member";
import {
  createProducer,
  setProducerLegalNotice,
} from "../support/producer-fixtures";
import { createTestSupabase } from "../support/supabase";

// 生産者の一覧(SCR-047)から生産者の詳細(SCR-048)を開き、オーナーがアプリケーション手数料の率を変える流れを、
// 本番と同じビルドで、画面から確かめる(基本設計書の TST-003。FR-015、FR-196、FR-279)。
// オーナーは1人だけのため、オーナーを作るこのファイルは、ほかの E2E テストが終わってから動かす
// (playwright.config.ts の chromium-serial。TST-023)。ファイルの中のテストも、順に動かす。
// Next.js は、前に開いたページを見えない状態で残すため、登録の情報の値は、詳細のページの項目(dd)から探す。

test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 10_000 });

const password = "correct-horse-battery";

// 管理者の入口でログインし、手段を登録するためのリンクから最初の手段を登録して、2段階目を終える。
// 終えたあとは、管理者の画面(SCR-046)にいる。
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

test("オーナーは、生産者の一覧から詳細を開き、率を変え、変えた記録を見られる(FR-015、FR-196、FR-279)", async ({
  page,
}) => {
  const db = createTestSupabase();
  const owner = await replaceOwner(db, { password });
  const producer = await createProducer(db);
  await signInAsAdmin(page, owner);

  await page.getByRole("link", { name: "生産者の一覧" }).click();
  await page.getByRole("link", { name: producer.email }).click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/producers/${producer.producerId}$`),
  );
  await expect(
    page.getByRole("definition").filter({ hasText: producer.email }),
  ).toBeVisible();
  await expect(page.getByText("今の率: 15%")).toBeVisible();
  await expect(page.getByText("率を変えた記録はありません。")).toBeVisible();

  const percentInput = page.getByRole("textbox", { name: "新しい率(%)" });
  const changeButton = page.getByRole("button", { name: "率を変える" });

  // 範囲の外の値は、受け付けず、入れた値を入力欄に戻す。
  await percentInput.fill("100");
  await changeButton.click();
  await expect(
    page.getByText(
      "率は、0以上100未満の数で、小数2桁までにしてください(例: 15、12.5)。",
    ),
  ).toBeVisible();
  await expect(percentInput).toHaveValue("100");

  // 率を変えると、今の率が変わり、変えた記録が、操作したオーナーとともに出る(FR-279)。
  await percentInput.fill("12.5");
  await changeButton.click();
  await expect(page).toHaveURL(/\?result=fee_rate_changed$/);
  await expect(
    page.getByText("アプリケーション手数料の率を変えました。"),
  ).toBeVisible();
  await expect(page.getByText("今の率: 12.5%")).toBeVisible();
  await expect(page.getByText("15% → 12.5%")).toBeVisible();
  await expect(page.getByText(`操作した管理者: ${owner.email}`)).toBeVisible();

  // 今の率と同じ値では、何も変えない。
  await percentInput.fill("12.5");
  await changeButton.click();
  await expect(
    page.getByText("今の率と同じため、変えていません。"),
  ).toBeVisible();
  await expect(page.getByText(/% → /)).toHaveCount(1);
});

test("スタッフは、生産者の詳細を見られるが、率を変える欄は出ない(FR-015、FR-196)", async ({
  page,
}) => {
  const db = createTestSupabase();
  const staff = await createStaff(db, { password });
  const producer = await createProducer(db);
  const removed = await createProducer(db, { removed: true });
  await setProducerLegalNotice(removed.producerId, {
    sellerName: "外れた牧場",
    postalCode: "9000001",
    prefectureCode: 47,
    addressLine: "那覇市1-1",
    phone: "0981112222",
    shippingPrefectureCode: 47,
  });
  await signInAsAdmin(page, staff);

  await page.goto(`/admin/producers/${producer.producerId}`);
  await expect(
    page.getByRole("definition").filter({ hasText: producer.email }),
  ).toBeVisible();
  await expect(page.getByText("今の率: 15%")).toBeVisible();
  await expect(
    page.getByText(
      "アプリケーション手数料の率を変えられるのは、オーナーだけです。",
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "率を変える" })).toHaveCount(0);

  // 公開の情報を、まだ入れていない生産者は、そのことを示す(Issue #326)。
  const publicProfile = page.getByRole("region", { name: "公開の情報" });
  await expect(
    publicProfile
      .getByRole("definition")
      .filter({ hasText: "まだ入れていない" }),
  ).toHaveCount(7);

  // 役割が外れた生産者も、詳細と、役割が外れた時点の表記を見られる(FR-196、TRN-041)。
  await page.goto(`/admin/producers/${removed.producerId}`);
  await expect(
    page.getByRole("definition").filter({ hasText: removed.email }),
  ).toBeVisible();
  await expect(page.getByText("役割が外れた日時")).toBeVisible();
  await expect(page.getByText("外れていない")).toHaveCount(0);
  await expect(
    publicProfile.getByRole("definition").filter({ hasText: "外れた牧場" }),
  ).toBeVisible();
  await expect(
    publicProfile
      .getByRole("definition")
      .filter({ hasText: "〒900-0001 沖縄県那覇市1-1" }),
  ).toBeVisible();
  await expect(
    publicProfile.getByRole("definition").filter({ hasText: /^沖縄県$/ }),
  ).toBeVisible();

  // 形の違う id と、記録にない生産者は、見つからないと示す。
  await page.goto("/admin/producers/not-a-uuid");
  await expect(page.getByText("この生産者は見つかりません。")).toBeVisible();
  await page.goto("/admin/producers/00000000-0000-4000-8000-000000000000");
  await expect(page.getByText("この生産者は見つかりません。")).toBeVisible();
});

test("ログインしていない人は、生産者の詳細を開けず、管理者の入口へ移る(AUTH-008)", async ({
  page,
}) => {
  const db = createTestSupabase();
  const producer = await createProducer(db);
  await page.goto(`/admin/producers/${producer.producerId}`);
  await expect(page).toHaveURL(/\/admin\/login$/);
});
