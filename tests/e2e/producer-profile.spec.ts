import { expect, type Page, test } from "@playwright/test";

import { createMember } from "../support/account-fixtures";
import { enrollFirstFactor, logInAsMember } from "../support/e2e-member";
import { createProducer } from "../support/producer-fixtures";
import { createTestSupabase } from "../support/supabase";

// 生産者の情報の画面(SCR-039)で、特定商取引法に基づく表記(FR-012)、生産者のページの情報(FR-014)、発送元の都道府県(FR-028)、
// ヤマト運輸との掛売り契約の有無(FR-286)を登録し、更新する流れを、本番と同じビルドで、画面から確かめる(基本設計書の TST-003。
// Issue #326、Issue #342)。
// 生産者は、データベースに直接作る(TST-023)。書き込みの関数が、ほかの生産者の行を書かないことと、ログインの状態と役割を
// 確かめることは、pgTAP のテスト(supabase/tests/database/producer_profiles.test.sql)で確かめる。

const password = "correct-horse-battery";

test.use({ actionTimeout: 10_000 });

// 文で探すときは、表示しているページの main の中だけを探す。Next.js(Cache Components)は、画面の中で移ったときに、
// 前のページを隠したまま残すため、ページ全体から文で探すと、隠れた前のページの文も見つかる。
function visibleMain(page: Page) {
  return page.getByRole("main");
}

test("生産者は、生産者の情報の画面で、表記、生産者のページの情報、発送元、掛売り契約の有無を登録し、更新できる(FR-012、FR-014、FR-028、FR-286)", async ({
  page,
}) => {
  const producer = await createProducer(createTestSupabase(), { password });
  await logInAsMember(page, producer.email, password);
  await expect(page).toHaveURL(/\/second-factor(\?|$)/);
  await enrollFirstFactor(page, producer.email);

  // 生産者の画面の枠のリンクから開ける。
  await page.goto("/producer");
  await page
    .getByRole("navigation", { name: "生産者の画面" })
    .getByRole("link", { name: "生産者の情報" })
    .click();
  await expect(page).toHaveURL(/\/producer\/profile$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "生産者の情報" }),
  ).toBeVisible();

  const legalNotice = page.getByRole("region", {
    name: "特定商取引法に基づく表記",
  });
  const saveLegalNotice = legalNotice.getByRole("button", {
    name: "表記を保存する",
  });

  // Stripe のアカウントがまだない生産者には、空の入力欄を示す(FR-282)。
  await expect(
    legalNotice.getByRole("textbox", { name: "氏名(名称)" }),
  ).toHaveValue("");
  await expect(legalNotice.getByRole("note")).toHaveCount(0);

  // 必要な項目が空のときは、保存しない(FR-012)。
  await saveLegalNotice.click();
  await expect(legalNotice.getByText("入力してください。")).toHaveCount(5);
  await expect(
    legalNotice.getByText("個人か法人かを選んでください。"),
  ).toBeVisible();

  // 法人を選ぶと、代表者または責任者の氏名の欄が出て、空のままでは保存しない。住所は、分けて入れる。
  await legalNotice.getByRole("radio", { name: "法人" }).check();
  await legalNotice
    .getByRole("textbox", { name: "氏名(名称)" })
    .fill("株式会社 テスト農園");
  const postalCode = legalNotice.getByRole("textbox", { name: "郵便番号" });
  const prefecture = legalNotice.getByRole("combobox", { name: "都道府県" });
  await prefecture.selectOption({ label: "東京都" });
  await legalNotice
    .getByRole("textbox", { name: "市区町村と番地" })
    .fill("千代田区千代田1-1");
  await legalNotice
    .getByRole("textbox", { name: "電話番号" })
    .fill("03-1111-2222");

  // 郵便番号は、7桁の数字でないと保存しない。入れた値は、消さずに戻す。
  await postalCode.fill("100-001");
  await saveLegalNotice.click();
  await expect(
    legalNotice.getByText("郵便番号は、7桁の数字で入れてください。"),
  ).toBeVisible();
  await expect(legalNotice.getByText("入力してください。")).toHaveCount(1);
  await expect(postalCode).toHaveValue("100-001");

  await legalNotice
    .getByRole("textbox", {
      name: "代表者または通信販売の業務の責任者の氏名",
    })
    .fill("山田 花子");
  await postalCode.fill("100-0001");
  await saveLegalNotice.click();
  await expect(page).toHaveURL(
    /\/producer\/profile\?result=legal_notice_saved$/,
  );
  await expect(
    visibleMain(page).getByRole("status").filter({
      hasText: "特定商取引法に基づく表記を保存しました。",
    }),
  ).toBeVisible();
  // 保存した値が、入力欄に入っている。郵便番号と電話番号は、ハイフンを外した形で保存する。
  await expect(legalNotice.getByRole("radio", { name: "法人" })).toBeChecked();
  await expect(postalCode).toHaveValue("1000001");
  await expect(prefecture).toHaveValue("13");
  await expect(
    legalNotice.getByRole("textbox", { name: "電話番号" }),
  ).toHaveValue("0311112222");

  // 表記を更新できる。個人に変えると、代表者または責任者の氏名の欄は出なくなる。
  // 保存のあとの行き先は1回目と同じため、先に結果のないページを開き直し、保存のあとの行き先を待ってから、
  // 読み込み直して、データベースに保存された値を確かめる(フォームの状態ではなく)。
  await page.goto("/producer/profile");
  await legalNotice.getByRole("radio", { name: "個人" }).check();
  await expect(
    legalNotice.getByRole("textbox", {
      name: "代表者または通信販売の業務の責任者の氏名",
    }),
  ).toHaveCount(0);
  await legalNotice
    .getByRole("textbox", { name: "氏名(名称)" })
    .fill("山田 太郎");
  await legalNotice
    .getByRole("textbox", { name: "建物名、部屋番号など(なければ空のまま)" })
    .fill("テストビル 2階");
  await saveLegalNotice.click();
  await expect(page).toHaveURL(
    /\/producer\/profile\?result=legal_notice_saved$/,
  );
  await page.reload();
  await expect(legalNotice.getByRole("radio", { name: "個人" })).toBeChecked();
  await expect(
    legalNotice.getByRole("textbox", {
      name: "代表者または通信販売の業務の責任者の氏名",
    }),
  ).toHaveCount(0);
  await expect(
    legalNotice.getByRole("textbox", { name: "氏名(名称)" }),
  ).toHaveValue("山田 太郎");
  await expect(
    legalNotice.getByRole("textbox", {
      name: "建物名、部屋番号など(なければ空のまま)",
    }),
  ).toHaveValue("テストビル 2階");

  // 生産者のページの情報(FR-014)。
  const producerPage = page.getByRole("region", { name: "生産者のページ" });
  await producerPage
    .getByRole("textbox", { name: "表示名(なければ空のまま)" })
    .fill("天空の森エミュー牧場");
  await producerPage
    .getByRole("textbox", { name: "紹介文(なければ空のまま)" })
    .fill("エミューを育てています。\n卵とオイルを出します。");
  await producerPage
    .getByRole("button", { name: "生産者のページの情報を保存する" })
    .click();
  await expect(page).toHaveURL(/\?result=page_saved$/);
  await expect(
    visibleMain(page).getByRole("status").filter({
      hasText: "生産者のページの情報を保存しました。",
    }),
  ).toBeVisible();
  await expect(
    producerPage.getByRole("textbox", { name: "紹介文(なければ空のまま)" }),
  ).toHaveValue("エミューを育てています。\n卵とオイルを出します。");

  // 発送元の都道府県(FR-028)。選ばないと保存しない。
  const shippingOrigin = page.getByRole("region", { name: "発送元" });
  const originPrefecture = shippingOrigin.getByRole("combobox", {
    name: "発送元の都道府県",
  });
  await shippingOrigin
    .getByRole("button", { name: "発送元を保存する" })
    .click();
  await expect(shippingOrigin.getByText("入力してください。")).toBeVisible();
  await originPrefecture.selectOption({ label: "北海道" });
  await shippingOrigin
    .getByRole("button", { name: "発送元を保存する" })
    .click();
  await expect(page).toHaveURL(/\?result=shipping_origin_saved$/);
  await expect(originPrefecture).toHaveValue("1");

  // 掛売り契約の有無(FR-286)。答えていないときは、どちらも選ばれていない。選ばないと保存しない。
  const creditContract = page.getByRole("region", {
    name: "ヤマト運輸との掛売り契約",
  });
  const hasContract = creditContract.getByRole("radio", { name: "結んでいる" });
  const noContract = creditContract.getByRole("radio", {
    name: "結んでいない",
  });
  await expect(hasContract).not.toBeChecked();
  await expect(noContract).not.toBeChecked();
  const saveContract = creditContract.getByRole("button", {
    name: "掛売り契約の有無を保存する",
  });
  await saveContract.click();
  await expect(
    creditContract.getByText("どちらかを選んでください。"),
  ).toBeVisible();
  await noContract.check();
  await saveContract.click();
  await expect(page).toHaveURL(/\?result=yamato_credit_contract_saved$/);
  await expect(
    visibleMain(page).getByText(
      "ヤマト運輸との掛売り契約の有無を保存しました。",
    ),
  ).toBeVisible();
  await expect(noContract).toBeChecked();
  // 変えられる。表記と同じく、結果のないページを開き直してから保存し、読み込み直して、保存された値を確かめる。
  await page.goto("/producer/profile");
  await hasContract.check();
  await saveContract.click();
  await expect(page).toHaveURL(/\?result=yamato_credit_contract_saved$/);
  await page.reload();
  await expect(hasContract).toBeChecked();
  await expect(noContract).not.toBeChecked();

  // 購入者が見るページ(生産者のページ、表記のページ)には、掛売り契約の有無を示さない(議事録_2026_1211)。
  // ページが表示されたことを、保存した表示名と氏名で確かめてから、示していないことを確かめる。
  for (const [path, shown] of [
    [`/producers/${producer.producerId}`, "天空の森エミュー牧場"],
    [`/producers/${producer.producerId}/legal-notice`, "山田 太郎"],
  ]) {
    await page.goto(path);
    await expect(visibleMain(page).getByText(shown).first()).toBeVisible();
    await expect(visibleMain(page).getByText(/掛売り/)).toHaveCount(0);
  }
});

test("ログインしていない人は、生産者の情報の画面を開くとログインのページに移り、生産者の役割がない会員は、ログインしても開けない(AUTH-007、AUTH-030)", async ({
  page,
}) => {
  const member = await createMember(createTestSupabase(), { password });

  await page.goto("/producer/profile");
  await expect(page).toHaveURL(/\/login\?next=%2Fproducer%2Fprofile$/);

  // ログインのあと、開こうとした画面に戻るが、役割がないため、ページがないことを示す。
  await logInAsMember(page, member.email, password, { stayOnPage: true });
  await expect(page).toHaveURL(/\/producer\/profile$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "ページが見つかりません" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "生産者の情報" })).toHaveCount(
    0,
  );
});
