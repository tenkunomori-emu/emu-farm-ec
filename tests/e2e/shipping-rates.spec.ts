import { expect, test } from "@playwright/test";

import { openTestDatabase } from "../support/supabase";

// 運賃表のページ(SCR-012)を、ログインしていない人が開けること(FR-030)を、本番と同じビルドで確かめる(TST-003。Issue #347)。
// 運賃表は、マイグレーションで入れた最初の運賃表(supabase/data/initial-shipping-rates.csv)である。
// 運賃表を取り込むテスト(producer-detail.serial.spec.ts)は、このファイルのテストが終わってから動き、最後に最初の運賃表に戻す。

test.use({ actionTimeout: 10_000 });

test("ログインしていない人が、運賃表のページを開き、確かめた日、発送元の地域ごとの運賃、クール宅急便の料金を見られる(FR-030)", async ({
  page,
}) => {
  const sql = openTestDatabase();
  let checkedOn: string;
  try {
    [{ checked_on: checkedOn }] = await sql<
      { checked_on: string }[]
    >`select checked_on::text from public.shipping_rate_table`;
  } finally {
    await sql.end();
  }
  const [year, month, day] = checkedOn.split("-").map(Number);

  await page.goto("/shipping-rates");
  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { level: 1, name: "運賃表" }),
  ).toBeVisible();
  await expect(
    main.getByText(`いつ確かめた運賃か: ${year}年${month}月${day}日`),
  ).toBeVisible();
  await expect(
    main.getByText(
      "同じ都道府県に送るときは、生産者によって、同一都道府県内運賃か通常の運賃になります。",
      { exact: false },
    ),
  ).toBeVisible();
  await expect(
    main.getByText("岐阜県、静岡県、愛知県、三重県", { exact: true }),
  ).toBeVisible();

  // 発送元の地域を選ぶと、その地域から送るときの表に移る。
  await main.getByRole("link", { name: "中部", exact: true }).click();
  await expect(page).toHaveURL(/\/shipping-rates#from-7$/);
  const chubu = main.getByRole("region", { name: "中部から送るとき" });
  const intra = chubu.getByRole("row", { name: /^同一都道府県内/ });
  await expect(intra.getByRole("cell").first()).toHaveText("790円");
  const kanto = chubu.getByRole("row", { name: /^関東/ });
  await expect(kanto.getByRole("cell").nth(1)).toHaveText("1,230円");

  // 同一都道府県内運賃がない沖縄発には、その行を置かない。
  const okinawa = main.getByRole("region", { name: "沖縄から送るとき" });
  await expect(
    okinawa.getByRole("row", { name: /^同一都道府県内/ }),
  ).toHaveCount(0);

  const cool = main.getByRole("region", { name: "クール宅急便の料金" });
  await expect(
    cool.getByRole("row", { name: /^60サイズ/ }).getByRole("cell"),
  ).toHaveText("275円");
});
