import { expect, test } from "@playwright/test";

import { createMember, uniqueEmail } from "../support/account-fixtures";
import {
  enrollFirstFactor,
  logInAsMember,
  openLoginFromHeader,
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
test("ヘッダーの「アカウント」からログインすると、注文の履歴へ移り、ログアウトのあとはログインのページが出る(FR-236、AUTH-013、AUTH-031)", async ({
  page,
}) => {
  const member = await createMember(createTestSupabase(), {
    email: uniqueEmail(),
    password,
  });

  await openLoginFromHeader(page);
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

// Issue #284。2段階認証が要る会員(生産者の役割)は、2段階目を終えたあとに、注文の履歴へ移る。
test("2段階認証が要る会員も、ヘッダーの「アカウント」からログインすると、2段階目のあとに注文の履歴へ移る(FR-236、AUTH-023)", async ({
  page,
  browser,
}) => {
  const producer = await createProducer(createTestSupabase(), { password });
  await logInAsMember(page, producer.email, password);
  // 手段を登録するためのリンクは、2段階目の画面に移ったあとに記録されるため、移るのを待つ。
  await expect(page).toHaveURL(/\/second-factor(\?|$)/);
  const secret = await enrollFirstFactor(page, producer.email);

  // 手段を登録したのとは別のブラウザーで、ログインしていない状態から始める。
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await openLoginFromHeader(otherPage);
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
