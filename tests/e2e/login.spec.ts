import { expect, test } from "@playwright/test";

import { createMember, uniqueEmail } from "../support/account-fixtures";
import {
  enrollFirstFactor,
  logInAsMember,
  openAccountFromHeader,
} from "../support/e2e-member";
import { createProducer } from "../support/producer-fixtures";
import { createTestSupabase } from "../support/supabase";
import { totpCode } from "../support/totp";

// ログインとログアウト(SCR-024、SCR-029)を、本番と同じビルドで、画面から確かめる(基本設計書の TST-003)。
// 会員は、テストの中で、ローカルの Supabase に作る(TST-023)。メールのリンクを開く流れは扱わない(TST-021)。
// 「登録を完了する」の前にログインできないことは、結合テスト(tests/integration/member-registration.test.ts)で確かめる。

const password = "correct-horse-battery";

test("ログインしていないと、注文の履歴からログインのページへ移り、ログインすると注文の履歴へ戻り、ログアウトできる(FR-145、AUTH-031)", async ({
  page,
}) => {
  const member = await createMember(createTestSupabase(), {
    email: uniqueEmail(),
    password,
  });

  await page.goto("/account/orders");
  await expect(page).toHaveURL(/\/login\?next=%2Faccount%2Forders$/);

  await page.getByLabel("メールアドレス").fill(member.email);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログインする" }).click();

  await expect(page).toHaveURL(/\/account\/orders$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "注文の履歴" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "ログアウトする" }).click();
  await expect(page).toHaveURL(/\/$/);

  // ログアウトしたあとは、もう一度、ログインのページへ移る。
  await page.goto("/account/orders");
  await expect(page).toHaveURL(/\/login\?next=%2Faccount%2Forders$/);
});

// Issue #284。ルーターの中で移ってきたログインのページから、ページを読み込み直さずにログインする。
test("ヘッダーの「アカウント」からログインすると、注文の履歴へ移り、ログアウトのあとはログインのページが出る(FR-145、AUTH-006、AUTH-031)", async ({
  page,
}) => {
  const member = await createMember(createTestSupabase(), {
    email: uniqueEmail(),
    password,
  });

  await openAccountFromHeader(page);
  await logInAsMember(page, member.email, password, { stayOnPage: true });

  await expect(page).toHaveURL(/\/account\/orders$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "注文の履歴" }),
  ).toBeVisible();

  // ログアウトしたあと、ヘッダーの「アカウント」を押すと、ログインしていたときの注文の履歴ではなく、ログインのページが出る。
  await page.getByRole("button", { name: "ログアウトする" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole("link", { name: "アカウント" }).click();
  await expect(page).toHaveURL(/\/login\?next=%2Faccount%2Forders$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "ログイン" }),
  ).toBeVisible();
});

// 2段階認証の手段(SCR-028)を、ログインせずに開いたときの移り先と、「サイトに戻る」の先(AUTH-046)。
test("2段階認証が要らない会員が、ログインせずに2段階認証の手段のページを開くと、ログインのあとにそのページへ戻り、「サイトに戻る」は注文の履歴へ移る(FR-145、AUTH-046)", async ({
  page,
}) => {
  const member = await createMember(createTestSupabase(), {
    email: uniqueEmail(),
    password,
  });

  await page.goto("/second-factor/methods");
  await expect(page).toHaveURL(/\/login\?next=%2Fsecond-factor%2Fmethods$/);

  await page.getByLabel("メールアドレス").fill(member.email);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログインする" }).click();

  await expect(page).toHaveURL(/\/second-factor\/methods$/);
  await expect(
    page.getByText("このアカウントでは、2段階認証の手段を使いません。"),
  ).toBeVisible();
  await page.getByRole("link", { name: "サイトに戻る" }).click();
  await expect(page).toHaveURL(/\/account\/orders$/);
});

// Issue #284。2段階認証が要る会員(生産者の役割)は、2段階目を終えたあとに、注文の履歴へ移る。
test("2段階認証が要る会員は、最初の手段を登録したあとの「サイトに戻る」で生産者の画面へ移り、ヘッダーの「アカウント」からログインすると、2段階目のあとに注文の履歴へ移る(FR-147、AUTH-007、AUTH-023、AUTH-046)", async ({
  page,
  browser,
}) => {
  const producer = await createProducer(createTestSupabase(), { password });
  await logInAsMember(page, producer.email, password);
  // 手段を登録するためのリンクは、2段階目の画面に移ったあとに記録されるため、移るのを待つ。
  await expect(page).toHaveURL(/\/second-factor(\?|$)/);
  const secret = await enrollFirstFactor(page, producer.email);

  // 手段の登録を終えた画面の「サイトに戻る」は、生産者の画面へ移る(AUTH-046)。
  await page.getByRole("link", { name: "サイトに戻る" }).click();
  await expect(page).toHaveURL(/\/producer$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "生産者の画面" }),
  ).toBeVisible();
  // 生産者の画面から、ルーターの中で、注文の履歴へ移る。
  await page
    .getByRole("navigation", { name: "生産者の画面" })
    .getByRole("link", { name: "注文の履歴(購入者の画面)" })
    .click();
  await expect(page).toHaveURL(/\/account\/orders$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "注文の履歴" }),
  ).toBeVisible();

  // 手段を登録したのとは別のブラウザーで、ログインしていない状態から始める。
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await openAccountFromHeader(otherPage);
  await logInAsMember(otherPage, producer.email, password, {
    stayOnPage: true,
  });
  await expect(otherPage).toHaveURL(
    /\/second-factor\?next=%2Faccount%2Forders$/,
  );
  await otherPage
    .getByLabel("認証アプリに表示されている6桁のコード")
    .fill(totpCode(secret));
  await otherPage.getByRole("button", { name: "確認する" }).click();

  await expect(otherPage).toHaveURL(/\/account\/orders$/);
  await expect(
    otherPage.getByRole("heading", { level: 1, name: "注文の履歴" }),
  ).toBeVisible();
  await other.close();
});

// Issue #284。ログインの途中の会員が、ルーターの中で2段階認証の確認に移ってきたときも、2段階目のあとに、戻るページへ移る。
// 2段階目を終えると、開いている2段階認証の確認のページも、サーバーが注文の履歴へ移そうとする(requirePendingSecondFactor)。
// フォームがページを読み込み直すのと重なっても、注文の履歴が出ることを確かめる。
test("ログインの途中の会員が、ヘッダーの「アカウント」から2段階認証の確認に移ると、2段階目のあとに注文の履歴へ移る(FR-147、AUTH-013、AUTH-023)", async ({
  page,
  browser,
}) => {
  const producer = await createProducer(createTestSupabase(), { password });
  await logInAsMember(page, producer.email, password);
  await expect(page).toHaveURL(/\/second-factor(\?|$)/);
  const secret = await enrollFirstFactor(page, producer.email);

  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await logInAsMember(otherPage, producer.email, password);
  await expect(otherPage).toHaveURL(/\/second-factor(\?|$)/);

  // ログインの途中のまま、トップページから「アカウント」を押す。注文の履歴は使えず、2段階認証の確認に移る(AUTH-013)。
  await openAccountFromHeader(
    otherPage,
    /\/second-factor\?next=%2Faccount%2Forders$/,
  );
  await otherPage
    .getByLabel("認証アプリに表示されている6桁のコード")
    .fill(totpCode(secret));
  await otherPage.getByRole("button", { name: "確認する" }).click();

  await expect(otherPage).toHaveURL(/\/account\/orders$/);
  await expect(
    otherPage.getByRole("heading", { level: 1, name: "注文の履歴" }),
  ).toBeVisible();
  await other.close();
});

// 画面のスクリプトが動く前に送られたときは、ブラウザーがフォームをそのまま送る。入口は、redirect() で移す
// (src/lib/login-flow.ts の moveAfterLogin)。スクリプトのファイルの読み込みを止めて、動く前の状態を作る
// (ページに埋め込まれたスクリプトは動く)。
test("画面のスクリプトが動く前にログインを送っても、注文の履歴へ移る(FR-145)", async ({
  page,
}) => {
  const member = await createMember(createTestSupabase(), {
    email: uniqueEmail(),
    password,
  });
  await page.route(/\/_next\/static\/.*\.js(\?.*)?$/, (route) => route.abort());

  await page.goto("/login?next=%2Faccount%2Forders");
  await page.getByLabel("メールアドレス").fill(member.email);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログインする" }).click();

  await expect(page).toHaveURL(/\/account\/orders$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "注文の履歴" }),
  ).toBeVisible();
});

test("パスワードが違うと、ログインできず、誤りの文を示し、メールアドレスを残す(AUTH-012)", async ({
  page,
}) => {
  const member = await createMember(createTestSupabase(), {
    email: uniqueEmail(),
    password,
  });

  await page.goto("/login");
  await page.getByLabel("メールアドレス").fill(member.email);
  await page.getByLabel("パスワード").fill("wrong-password");
  await page.getByRole("button", { name: "ログインする" }).click();

  await expect(
    page.getByText("メールアドレスかパスワードが正しくありません。"),
  ).toBeVisible();
  await expect(page.getByLabel("メールアドレス")).toHaveValue(member.email);
  await expect(page).toHaveURL(/\/login$/);
});

test("パスワードの欄は、「表示する」で文字を見せ、「隠す」で戻す", async ({
  page,
}) => {
  await page.goto("/login");
  const passwordInput = page.getByLabel("パスワード");

  await expect(passwordInput).toHaveAttribute("type", "password");
  // ボタンは、画面のスクリプトが動いてから働く。動く前に押したときは、押し直す。
  await expect(async () => {
    await page.getByRole("button", { name: "表示する" }).click();
    await expect(passwordInput).toHaveAttribute("type", "text", {
      timeout: 1_000,
    });
  }).toPass();
  await page.getByRole("button", { name: "隠す" }).click();
  await expect(passwordInput).toHaveAttribute("type", "password");
});
