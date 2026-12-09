import { randomUUID } from "node:crypto";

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

// 運賃表の管理(SCR-050。FR-029)。運賃表は、すべてのテストで1つで、都道府県と送料の保存は、表をまとめて置き換える。
// 書き込みのたびに運賃表の版が変わり、ほかのテストの書き込みと重なると、保存が断られる。そのため、このファイルに置く(TST-023)。
// 地域と箱のサイズの名前には、このテストだけの印を付け、終わりに消す。

// 文で探すときは、表示しているページの main の中だけを探す(Next.js は、前のページを隠したまま残す)。
function visibleMain(page: Page) {
  return page.getByRole("main");
}

// ボタンを押し、Server Action の応答が返るまで待つ。同じ結果の URL に続けて戻る操作があり、URL だけでは、
// 操作が終わったことを確かめられないためである。このあとで、その操作で変わった表示を確かめる。
async function submit(page: Page, buttonName: string): Promise<void> {
  const done = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().includes("/admin/shipping-rates"),
  );
  await visibleMain(page).getByRole("button", { name: buttonName }).click();
  await done;
}

test("スタッフは、運賃表の管理で、地域、都道府県、箱のサイズ、送料を登録し、更新し、消せる。古い画面からは保存できない(FR-029)", async ({
  page,
}) => {
  const db = createTestSupabase();
  const staff = await createStaff(db, { password });
  const mark = randomUUID().slice(0, 8);
  const zoneA = `地域A-${mark}`;
  const zoneB = `地域B-${mark}`;
  const boxSize = `箱-${mark}`;
  await signInAsAdmin(page, staff);

  await page.getByRole("link", { name: "運賃表の管理" }).click();
  await expect(page).toHaveURL(/\/admin\/shipping-rates$/);
  const main = visibleMain(page);

  // 別の画面で地域Aを足す。先に開いていた画面は、古い運賃表のままになる。
  const otherPage = await page.context().newPage();
  await otherPage.goto("/admin/shipping-rates");
  const otherMain = visibleMain(otherPage);
  await otherMain.getByLabel("新しい地域の名前").fill(zoneA);
  await otherMain
    .getByRole("form", { name: "地域を足す" })
    .getByLabel("並び順")
    .fill("901");
  await submit(otherPage, "地域を足す");
  await expect(otherPage).toHaveURL(/\?result=zone_saved$/);
  await expect(
    otherMain.getByRole("button", { name: `${zoneA}を消す` }),
  ).toBeVisible();
  await otherPage.close();

  // 古い画面からは、保存できない。いまの運賃表が表示され、そこからは保存できる。
  await main.getByLabel("新しい地域の名前").fill(zoneB);
  await main
    .getByRole("form", { name: "地域を足す" })
    .getByLabel("並び順")
    .fill("902");
  await submit(page, "地域を足す");
  await expect(page).toHaveURL(/\?result=stale$/);
  await expect(main.getByRole("alert")).toContainText(
    "ほかの画面で運賃表が変わったため、保存していません。",
  );
  await expect(
    main.getByRole("button", { name: `${zoneA}を消す` }),
  ).toBeVisible();
  await expect(
    main.getByRole("button", { name: `${zoneB}を消す` }),
  ).toHaveCount(0);

  await main.getByLabel("新しい地域の名前").fill(zoneB);
  await main
    .getByRole("form", { name: "地域を足す" })
    .getByLabel("並び順")
    .fill("902");
  await submit(page, "地域を足す");
  await expect(page).toHaveURL(/\?result=zone_saved$/);
  await expect(main.getByText("地域を保存しました。")).toBeVisible();
  await expect(
    main.getByRole("button", { name: `${zoneB}を消す` }),
  ).toBeVisible();

  // 同じ名前の地域は、足せない。
  await main.getByLabel("新しい地域の名前").fill(zoneA);
  await main
    .getByRole("form", { name: "地域を足す" })
    .getByLabel("並び順")
    .fill("903");
  await submit(page, "地域を足す");
  await expect(page).toHaveURL(/\?result=zone_duplicate$/);
  await expect(main.getByRole("alert")).toContainText(
    "同じ名前の地域があります。保存していません。",
  );

  // 都道府県(沖縄県)を、地域Aに入れる。読み込み直しても、選んだ地域が出る。
  const okinawa = main.getByLabel("沖縄県", { exact: true });
  await okinawa.selectOption({ label: zoneA });
  await submit(page, "都道府県の地域を保存する");
  await expect(page).toHaveURL(/\?result=prefectures_saved$/);
  await page.reload();
  await expect(
    okinawa.locator("option:checked"),
    "保存した地域が選ばれている",
  ).toHaveText(zoneA);

  // 都道府県が入っている地域は、消せない。
  await submit(page, `${zoneA}を消す`);
  await expect(page).toHaveURL(/\?result=zone_in_use$/);
  // 同じ文が、節の説明にもあるため、結果の知らせ(alert)の中で探す。
  await expect(main.getByRole("alert")).toContainText(
    "都道府県が入っている地域は、消せません。",
  );
  await expect(
    main.getByRole("button", { name: `${zoneA}を消す` }),
  ).toHaveCount(1);

  // 箱のサイズを足す。
  await main.getByLabel("新しい箱のサイズの名前").fill(boxSize);
  await main
    .getByRole("form", { name: "箱のサイズを足す" })
    .getByLabel("並び順")
    .fill("901");
  await submit(page, "箱のサイズを足す");
  await expect(page).toHaveURL(/\?result=box_size_saved$/);
  await expect(
    main.getByRole("button", { name: `${boxSize}を消す` }),
  ).toBeVisible();

  // 送料を入れて保存する。入れなかった組み合わせは、空のまま残る。
  const rateAB = main.getByLabel(
    `${boxSize}、${zoneA}から${zoneB}への送料(円)`,
  );
  const rateBA = main.getByLabel(
    `${boxSize}、${zoneB}から${zoneA}への送料(円)`,
  );
  await rateAB.fill("1200");
  await submit(page, `${boxSize}の送料を保存する`);
  await expect(page).toHaveURL(/\?result=rates_saved$/);
  await expect(main.getByText("送料を保存しました。")).toBeVisible();
  await page.reload();
  await expect(rateAB).toHaveValue("1200");
  await expect(rateBA).toHaveValue("");

  // 送料を変える。
  await rateAB.fill("0");
  await rateBA.fill("99999");
  await submit(page, `${boxSize}の送料を保存する`);
  await expect(page).toHaveURL(/\?result=rates_saved$/);
  await page.reload();
  await expect(rateAB).toHaveValue("0");
  await expect(rateBA).toHaveValue("99999");

  // 送料が入っている箱のサイズは、消せない。
  await submit(page, `${boxSize}を消す`);
  await expect(page).toHaveURL(/\?result=box_size_in_use$/);
  // 同じ文が、節の説明にもあるため、結果の知らせ(alert)の中で探す。
  await expect(main.getByRole("alert")).toContainText(
    "送料が入っている箱のサイズは、消せません。",
  );

  // 地域の名前を変える。送料の表の見出しも変わる。
  const renamed = `地域B2-${mark}`;
  await main
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: `${zoneB}を保存する` }) })
    .getByLabel("地域の名前")
    .fill(renamed);
  await submit(page, `${zoneB}を保存する`);
  await expect(page).toHaveURL(/\?result=zone_saved$/);
  await expect(
    main.getByLabel(`${boxSize}、${zoneA}から${renamed}への送料(円)`),
  ).toHaveValue("0");

  // 片付ける。送料を空にして箱のサイズを消し、都道府県を外して地域を消す。
  await main
    .getByLabel(`${boxSize}、${zoneA}から${renamed}への送料(円)`)
    .fill("");
  await main
    .getByLabel(`${boxSize}、${renamed}から${zoneA}への送料(円)`)
    .fill("");
  await submit(page, `${boxSize}の送料を保存する`);
  await expect(page).toHaveURL(/\?result=rates_saved$/);
  await submit(page, `${boxSize}を消す`);
  await expect(page).toHaveURL(/\?result=box_size_deleted$/);
  await expect(
    main.getByRole("button", { name: `${boxSize}を消す` }),
  ).toHaveCount(0);

  await okinawa.selectOption({ label: "入れない" });
  await submit(page, "都道府県の地域を保存する");
  await expect(page).toHaveURL(/\?result=prefectures_saved$/);
  await expect(main.getByTestId("unassigned-prefectures")).toContainText(
    "沖縄県",
  );
  for (const name of [zoneA, renamed]) {
    await submit(page, `${name}を消す`);
    await expect(page).toHaveURL(/\?result=zone_deleted$/);
    await expect(
      main.getByRole("button", { name: `${name}を消す` }),
    ).toHaveCount(0);
  }
});
