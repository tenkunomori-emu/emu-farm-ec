import { expect, test } from "@playwright/test";

import {
  createProducer,
  setProducerLegalNotice,
  setProducerPage,
} from "../support/producer-fixtures";
import { createTestSupabase } from "../support/supabase";

// 生産者のページ(SCR-010)と、特定商取引法に基づく表記のページ(SCR-011)を、ログインしていない人が開けること
// (FR-210、FR-013)を、本番と同じビルドで確かめる(TST-003。Issue #332)。生産者と公開の情報は、データベースに直接作る(TST-023)。
// 行ごとの決まり(役割が外れた生産者の行を読めないこと)は、pgTAP のテスト(supabase/tests/database/producer_profiles.test.sql)で確かめる。

test.use({ actionTimeout: 10_000 });

test("ログインしていない人が、生産者のページと表記のページを開き、生産者が登録した情報とサイトで共通の項目を見られる(FR-013、FR-210)", async ({
  page,
}) => {
  const producer = await createProducer(createTestSupabase());
  await setProducerPage(producer.producerId, {
    displayName: "テスト農園",
    introduction: "山の上で育てています。\n毎朝、収穫しています。",
  });
  await setProducerLegalNotice(producer.producerId, {
    sellerName: "山田 太郎",
    postalCode: "9000001",
    prefectureCode: 47,
    addressLine: "那覇市1-1",
    phone: "0981112222",
    shippingPrefectureCode: 47,
  });

  await page.goto(`/producers/${producer.producerId}`);
  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { level: 1, name: "テスト農園" }),
  ).toBeVisible();
  await expect(main.getByText("毎朝、収穫しています。")).toBeVisible();

  await main.getByRole("link", { name: "特定商取引法に基づく表記" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/producers/${producer.producerId}/legal-notice$`),
  );
  const notice = page.getByRole("main");
  await expect(
    notice.getByRole("heading", { level: 1, name: "特定商取引法に基づく表記" }),
  ).toBeVisible();
  const seller = notice.getByRole("region", { name: "販売事業者" });
  await expect(seller.getByText("山田 太郎")).toBeVisible();
  await expect(seller.getByText("〒900-0001 沖縄県那覇市1-1")).toBeVisible();
  await expect(seller.getByText("0981112222")).toBeVisible();
  // 個人の表記には、代表者の項目を出さない。
  await expect(
    seller.getByText("代表者または通信販売の業務の責任者"),
  ).toHaveCount(0);
  const terms = notice.getByRole("region", { name: "販売の条件" });
  for (const label of [
    "販売価格",
    "送料",
    "支払いの方法",
    "支払いの時期",
    "引渡時期",
    "返品と取り消し",
  ]) {
    await expect(terms.getByText(label, { exact: true })).toBeVisible();
  }
  await expect(terms.getByRole("link", { name: "利用規約" })).toHaveAttribute(
    "href",
    "/terms",
  );

  // 生産者のページに戻れる。
  await notice.getByRole("link", { name: "テスト農園に戻る" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/producers/${producer.producerId}$`),
  );

  // 表記のページの「送料」から、運賃表のページを開ける(FR-030、SCR-012)。
  await page.goBack();
  await expect(page).toHaveURL(
    new RegExp(`/producers/${producer.producerId}/legal-notice$`),
  );
  await terms.getByRole("link", { name: "運賃表" }).click();
  await expect(page).toHaveURL(/\/shipping-rates$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "運賃表" }),
  ).toBeVisible();
});

test("表示名と表記をまだ入れていない生産者のページは、準備中と示し、表記のページは、まだ登録していないと示す", async ({
  page,
}) => {
  const producer = await createProducer(createTestSupabase());

  await page.goto(`/producers/${producer.producerId}`);
  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { level: 1, name: "準備中の生産者" }),
  ).toBeVisible();
  await expect(
    main.getByText("この生産者のページは、準備中です。"),
  ).toBeVisible();

  await page.goto(`/producers/${producer.producerId}/legal-notice`);
  await expect(
    page
      .getByRole("region", { name: "販売事業者" })
      .getByText("この生産者は、まだ表記を登録していません。", {
        exact: false,
      }),
  ).toBeVisible();
});

test("役割が外れた生産者と、記録にない生産者のページは、見つからないと示す(FR-163)", async ({
  page,
}) => {
  const removed = await createProducer(createTestSupabase(), { removed: true });
  for (const path of [
    `/producers/${removed.producerId}`,
    `/producers/${removed.producerId}/legal-notice`,
    "/producers/00000000-0000-4000-8000-000000000000",
    "/producers/not-a-producer/legal-notice",
  ]) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { name: "ページが見つかりません" }),
    ).toBeVisible();
  }
});
