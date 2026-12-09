import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";

import { createMember } from "../support/account-fixtures";
import { enrollFirstFactor, logInAsMember } from "../support/e2e-member";
import {
  createProducer,
  releaseStripeAccountId,
  setStripeAccountState,
} from "../support/producer-fixtures";
import { createTestAnonClient, createTestSupabase } from "../support/supabase";

// 生産者の画面の入口と枠、受け取りの登録と設定(SCR-040、SCR-041。FR-010、FR-148)を、本番と同じビルドで、画面から確かめる
// (基本設計書の TST-003)。生産者は、データベースに直接作る(TST-023)。同意の画面は、tests/e2e/producer-consent.spec.ts で確かめる。
// 部品の中身(Stripe のログインと入力)は確かめない。SMS の確認コードを使うため、検証の環境で人が確かめる(Issue #280 の完了の条件)。
// 部品が読み込めないときの表示は、ブラウザーの読み込みを止めるか、部品を使う許可を作れない生産者で確かめる(IF-102、TST-039)。

const password = "correct-horse-battery";

// 文で探すときは、表示しているページの main の中だけを探す。Next.js(Cache Components)は、画面の中で移ったときに、
// 前のページを隠したまま残すため、ページ全体から文で探すと、隠れた前のページの文も見つかる。
// 役割で探す(getByRole)と、隠れたものは含まれない。
function visibleMain(page: Page) {
  return page.getByRole("main");
}

// 求めがなく、支払いの受け付けが無効のときに示す案内。
const waiting =
  "情報を提出した直後は、Stripe の確認に数分かかることがあります。しばらくしてから、このページを読み込み直してください。";

test.use({ actionTimeout: 10_000 });

test("Stripe のアカウントがまだない生産者は、注文の履歴から生産者の画面に移れ、受け取りの登録が準備中と示される(FR-148、TRN-034 の下の注記)", async ({
  page,
}) => {
  const producer = await createProducer(createTestSupabase(), { password });

  // 生産者の役割を持つ会員は、ログインのあと、2段階認証の手段の登録を求められる(FR-247)。
  await logInAsMember(page, producer.email, password);
  await expect(page).toHaveURL(/\/second-factor(\?|$)/);
  await enrollFirstFactor(page, producer.email);

  // 注文の履歴に、生産者の画面へのリンクがある(FR-148)。
  await page.goto("/account/orders");
  await page.getByRole("link", { name: "生産者の画面へ" }).click();
  await expect(page).toHaveURL(/\/producer$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "生産者の画面" }),
  ).toBeVisible();
  await expect(
    visibleMain(page).getByText("売上の受け取りの登録を準備しています。"),
  ).toBeVisible();

  // 枠のリンクから、受け取りの登録に移れる。用意するものの案内があり、部品の代わりに準備中と示す。
  const nav = page.getByRole("navigation", { name: "生産者の画面" });
  await expect(
    nav.getByRole("link", { name: "注文の履歴(購入者の画面)" }),
  ).toBeVisible();
  await expect(
    nav.getByRole("link", { name: "2段階認証の手段" }),
  ).toBeVisible();
  await nav.getByRole("link", { name: "受け取りの登録" }).click();
  await expect(page).toHaveURL(/\/producer\/onboarding$/);
  await expect(
    page.getByRole("heading", { level: 2, name: "登録の前に用意するもの" }),
  ).toBeVisible();
  await expect(
    visibleMain(page).getByText("写真付きの身分証明書"),
  ).toBeVisible();
  await expect(
    visibleMain(page).getByText("売上の受け取りの登録を準備しています。"),
  ).toBeVisible();

  await page
    .getByRole("navigation", { name: "生産者の画面" })
    .getByRole("link", { name: "受け取りの設定" })
    .click();
  await expect(page).toHaveURL(/\/producer\/settings$/);
  await expect(
    visibleMain(page).getByText("売上の受け取りの登録を準備しています。"),
  ).toBeVisible();
});

test("Stripe が情報を求めている生産者には、生産者の画面の入口に、期限と、注文できないことと、受け取りの登録へ進む案内を示す(IF-012、FR-260)", async ({
  page,
}) => {
  // Stripe のアカウントの ID は、実在しない値にする。部品を使う許可は作れず、部品の場所には、読み込めないことを示す。
  const producer = await createProducer(createTestSupabase(), {
    password,
    stripeAccountId: `acct_e2e${randomUUID().replaceAll("-", "")}`,
  });
  await setStripeAccountState(producer.producerId, {
    requirementsDue: true,
    requirementsDeadline: new Date("2027-01-19T15:00:00.000Z"),
    paymentsEnabled: false,
  });

  await logInAsMember(page, producer.email, password);
  await expect(page).toHaveURL(/\/second-factor(\?|$)/);
  await enrollFirstFactor(page, producer.email);

  await page.goto("/producer");
  const main = visibleMain(page);
  await expect(
    main.getByText(
      "決済を扱う Stripe が、売上の受け取りに必要な情報の提出を求めています。",
    ),
  ).toBeVisible();
  await expect(
    main.getByText("提出の期限は、2027年1月20日 0:00(日本時間)です。"),
  ).toBeVisible();
  await expect(
    main.getByText(
      "Stripe が支払いの受け付けを有効にするまで、あなたの商品は注文できません。",
    ),
  ).toBeVisible();
  await expect(
    main.getByText("売上の受け取りの登録を準備しています。"),
  ).toHaveCount(0);

  // 求めがあるときは、確認を待つ案内ではなく、受け取りの登録への案内を示す。
  await expect(main.getByText(waiting)).toHaveCount(0);

  await main.getByRole("link", { name: "受け取りの登録へ進む" }).click();
  await expect(page).toHaveURL(/\/producer\/onboarding$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "受け取りの登録" }),
  ).toBeVisible();
});

test("生産者の画面のあいだを移ったときは、そのときの Stripe の状態を示し、求めがなく受け付けが無効のときは、Stripe の確認を待つ案内を示す(IF-012、FR-260)", async ({
  page,
}) => {
  // 支払いの受け付けが有効で、求めのない生産者から始める。Stripe のアカウントの ID は、実在しない値にする(部品を使う許可は作れない)。
  const producer = await createProducer(createTestSupabase(), {
    password,
    stripeAccountId: `acct_e2e${randomUUID().replaceAll("-", "")}`,
  });
  await setStripeAccountState(producer.producerId, {
    requirementsDue: false,
    requirementsDeadline: null,
    paymentsEnabled: true,
  });
  const stopped =
    "Stripe が支払いの受け付けを有効にするまで、あなたの商品は注文できません。";

  await logInAsMember(page, producer.email, password);
  await expect(page).toHaveURL(/\/second-factor(\?|$)/);
  await enrollFirstFactor(page, producer.email);

  await page.goto("/producer");
  await expect(
    page.getByRole("heading", { level: 1, name: "生産者の画面" }),
  ).toBeVisible();
  await expect(visibleMain(page).getByText(stopped)).toHaveCount(0);

  // 受け取りの登録に移り、生産者の画面へ戻るリンクが表示されるまで待つ。
  await page
    .getByRole("navigation", { name: "生産者の画面" })
    .getByRole("link", { name: "受け取りの登録" })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "受け取りの登録" }),
  ).toBeVisible();
  const backLink = page
    .getByRole("navigation", { name: "生産者の画面" })
    .getByRole("link", { name: "生産者の画面" });
  await expect(backLink).toBeVisible();

  // その間に、Stripe が支払いの受け付けを止めた(知らせの入口が状態を書いた)ことにする。
  await setStripeAccountState(producer.producerId, {
    requirementsDue: false,
    requirementsDeadline: null,
    paymentsEnabled: false,
  });

  await backLink.click();
  await expect(page).toHaveURL(/\/producer$/);
  await expect(visibleMain(page).getByText(stopped)).toBeVisible();
  // 求めがなく、受け付けが無効のとき(提出の直後の、Stripe の確認を待つ間など)は、読み込み直しを案内する。
  await expect(visibleMain(page).getByText(waiting)).toBeVisible();
  await expect(
    visibleMain(page).getByRole("link", { name: "受け取りの登録へ進む" }),
  ).toHaveCount(0);
});

test("ログインしていない人は、生産者の画面を開くとログインのページに移り、生産者の役割がない会員は、ログインしても生産者の画面を開けない(AUTH-007、AUTH-030)", async ({
  page,
}) => {
  const member = await createMember(createTestSupabase(), { password });

  await page.goto("/producer");
  await expect(page).toHaveURL(/\/login\?next=%2Fproducer$/);

  // ログインのあと、開こうとした生産者の画面に戻るが、役割がないため、ページがないことを示す。
  await logInAsMember(page, member.email, password, { stayOnPage: true });
  await expect(page).toHaveURL(/\/producer$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "ページが見つかりません" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "生産者の画面" })).toHaveCount(
    0,
  );
  await expect(page.getByRole("link", { name: "受け取りの登録" })).toHaveCount(
    0,
  );

  // 注文の履歴に、生産者の画面へのリンクはない(FR-148)。
  await page.goto("/account/orders");
  await expect(
    page.getByRole("heading", { level: 1, name: "注文の履歴" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "生産者の画面へ" })).toHaveCount(
    0,
  );
});

// Stripe の部品が読み込めないときは、その部品の場所に、読み込めないことを示す(IF-102、Issue #289)。
// 読み込めないことは、ブラウザーの読み込みを止めて起こす(TST-039)。部品を読み込もうとさせるため、
// CI には、CI のサンドボックスの公開可能キーを置く(STRIPE_PUBLISHABLE_KEY)。
const unavailableSettings = [
  "「登録した情報」を読み込めませんでした。",
  "「Stripe からの書類」を読み込めませんでした。",
  "「Stripe からのお知らせ」を読み込めませんでした。",
];

function stripeTestConnectedAccountId(): string {
  const accountId = process.env.STRIPE_TEST_CONNECTED_ACCOUNT_ID;
  if (!accountId) {
    throw new Error(
      "環境変数 STRIPE_TEST_CONNECTED_ACCOUNT_ID が設定されていません",
    );
  }
  return accountId;
}

async function openSettingsAsProducer(
  page: Page,
  stripeAccountId: string,
): Promise<void> {
  const producer = await createProducer(createTestSupabase(), {
    password,
    stripeAccountId,
  });
  await setStripeAccountState(producer.producerId, {
    requirementsDue: false,
    requirementsDeadline: null,
    paymentsEnabled: true,
  });
  await logInAsMember(page, producer.email, password);
  await expect(page).toHaveURL(/\/second-factor(\?|$)/);
  await enrollFirstFactor(page, producer.email);
  await page.goto("/producer/settings");
  await expect(
    page.getByRole("heading", { level: 1, name: "受け取りの設定" }),
  ).toBeVisible();
}

test("Stripe の部品のスクリプトが読み込めないときは、部品の場所に、読み込めないことを示す(IF-102、TST-039)", async ({
  page,
}) => {
  // 部品を使う許可は作れるよう、実在するテスト用のアカウントを使う。読み込めないのは、スクリプトだけにする。
  const accountId = stripeTestConnectedAccountId();
  await releaseStripeAccountId(accountId);
  await page.route("https://connect-js.stripe.com/**", (route) =>
    route.abort(),
  );

  await openSettingsAsProducer(page, accountId);

  for (const text of unavailableSettings) {
    await expect(visibleMain(page).getByText(text)).toBeVisible();
  }
  // 部品を使わないリンクは、そのまま使える。
  await expect(
    page
      .getByRole("navigation", { name: "生産者の画面" })
      .getByRole("link", { name: "生産者の画面" }),
  ).toBeVisible();
});

test("部品を使う許可を作れないときは、部品の場所に、読み込めないことを示す(IF-102、IF-020)", async ({
  page,
}) => {
  // Stripe のアカウントの ID を、実在しない値にする。Stripe は許可を作らず、サイトの入口は誤りを投げ、部品が onLoadError を呼ぶ。
  // スクリプトが読み込めないときも同じ文が出る(useScriptLoadFailure)ため、スクリプトが読み込めたことを確かめてから、表示を確かめる。
  const scriptLoaded = page.waitForResponse(
    (response) =>
      response.url() === "https://connect-js.stripe.com/v1.0/connect.js" &&
      response.ok(),
  );
  await openSettingsAsProducer(
    page,
    `acct_e2e${randomUUID().replaceAll("-", "")}`,
  );
  await scriptLoaded;
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          typeof (window as { StripeConnect?: { init?: unknown } })
            .StripeConnect?.init === "function",
      ),
    )
    .toBe(true);

  for (const text of unavailableSettings) {
    await expect(visibleMain(page).getByText(text)).toBeVisible();
  }
});

test("Stripe の登録を終えた生産者には、Stripe に登録した情報を、表記の入力欄の最初の値として示し、保存するまで公開しない(FR-282、IF-110)", async ({
  page,
}) => {
  // 実在するテスト用のアカウント(TST-024)を使う。登録した値は、開発の進め方(CONTRIBUTING.md)の
  // 「支払いを受け付けられる連結アカウントの登録」のテスト用の値である(個人。郵便番号は 100-0001)。
  const accountId = stripeTestConnectedAccountId();
  await releaseStripeAccountId(accountId);
  const db = createTestSupabase();
  const producer = await createProducer(db, {
    password,
    stripeAccountId: accountId,
  });
  await logInAsMember(page, producer.email, password);
  await expect(page).toHaveURL(/\/second-factor(\?|$)/);
  await enrollFirstFactor(page, producer.email);
  await page.goto("/producer/profile");

  const legalNotice = page.getByRole("region", {
    name: "特定商取引法に基づく表記",
  });
  await expect(
    legalNotice.getByRole("note").filter({ hasText: "まだ保存していません。" }),
  ).toBeVisible();
  await expect(legalNotice.getByRole("radio", { name: "個人" })).toBeChecked();
  await expect(
    legalNotice.getByRole("textbox", { name: "氏名(名称)" }),
  ).not.toHaveValue("");
  await expect(
    legalNotice.getByRole("textbox", { name: "郵便番号" }),
  ).toHaveValue("1000001");
  await expect(
    legalNotice.getByRole("combobox", { name: "都道府県" }),
  ).not.toHaveValue("");
  await expect(
    legalNotice.getByRole("textbox", { name: "市区町村と番地" }),
  ).not.toHaveValue("");

  // 入力欄に入れただけでは、保存も公開もしない。ログインしていない人の立場で、公開の情報を読んで確かめる。
  const { data: published, error } = await createTestAnonClient()
    .from("producer_profiles")
    .select("seller_name, postal_code")
    .eq("producer_id", producer.producerId)
    .single();
  expect(error).toBeNull();
  expect(published).toEqual({ seller_name: null, postal_code: null });

  // 生産者が確かめて保存すると、保存される。電話番号は、Stripe のテスト用の番号が国内の形でないときは空のため、入れ直す。
  await legalNotice
    .getByRole("textbox", { name: "電話番号" })
    .fill("03-1234-5678");
  await legalNotice.getByRole("button", { name: "表記を保存する" }).click();
  await expect(page).toHaveURL(
    /\/producer\/profile\?result=legal_notice_saved$/,
  );
  // 保存したあとは、保存した値を示し、Stripe の情報を入れた案内は出さない。
  await page.reload();
  await expect(legalNotice.getByRole("note")).toHaveCount(0);
  await expect(
    legalNotice.getByRole("textbox", { name: "郵便番号" }),
  ).toHaveValue("1000001");
});
