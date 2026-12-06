import { expect, type Page } from "@playwright/test";

import { createLinkToken } from "@/modules/account/link-token";

import { createTestSupabase } from "./supabase";
import { totpCode } from "./totp";

// E2E テストで、会員がログインし、2段階認証の最初の手段を登録する手順。
// 生産者の役割を持つ会員の画面を確かめるテスト(tests/e2e/producer-*.spec.ts)が使う。

// リンクの値を作る秘密の値。動いているアプリと同じ値を、テストの環境変数で受け取る。
export function linkTokenSecret(): string {
  const secret = process.env.LINK_TOKEN_SECRET;
  if (!secret) {
    throw new Error("環境変数 LINK_TOKEN_SECRET が設定されていません");
  }
  return secret;
}

// 会員のログインのページでログインする。生産者の役割を持つ会員は、2段階目の画面(SCR-025)に移る(FR-147、FR-236)。
// stayOnPage のときは、ログインのページを開き直さず、今のページ(ほかのページから移ってきたログインのページ)で入力する。
// 移ってきたときの戻る先(?next=)を保つためである。
export async function logInAsMember(
  page: Page,
  email: string,
  password: string,
  options: { stayOnPage?: boolean } = {},
): Promise<void> {
  if (!options.stayOnPage) {
    await page.goto("/login");
  }
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログインする" }).click();
}

// 手段を登録するためのリンク(FR-247)から、最初の手段を登録して、2段階目を終える。
// 認証アプリの秘密の文字を返す。次のログインで、コードを作るために使う。
export async function enrollFirstFactor(
  page: Page,
  email: string,
): Promise<string> {
  const db = createTestSupabase();
  const { data: target, error: targetError } = await db.rpc(
    "account_find_registration_target",
    { p_email: email },
  );
  if (targetError) {
    throw targetError;
  }
  const { data, error } = await db
    .from("expiring_links")
    .select("id")
    .eq("purpose", "second_factor_enrollment")
    .eq("auth_user_id", target.auth_user_id ?? "")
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
  return secret;
}

// ヘッダーの「アカウント」を押して、ルーターの中で、ログインのページ(ログインの途中の人は、2段階認証の確認)に移る(Issue #284)。
// 画面のスクリプトが動く前に押すと、ブラウザーがページを読み込み直すため、ルーターの中で移ったときの不具合を確かめられない。
// 移る前に window に印を置き、移ったあとに印が残っていること(ページを読み込み直していないこと)を確かめる。
// 印が消えていたら、トップページからやり直す。
export async function openAccountFromHeader(
  page: Page,
  landing: RegExp = /\/login\?next=%2Faccount%2Forders$/,
): Promise<void> {
  await expect(async () => {
    await page.goto("/");
    await page.evaluate(() => {
      (window as { sameDocument?: boolean }).sameDocument = true;
    });
    await page.getByRole("link", { name: "アカウント" }).click();
    await expect(page).toHaveURL(landing, { timeout: 5_000 });
    expect(
      await page.evaluate(
        () => (window as { sameDocument?: boolean }).sameDocument === true,
      ),
    ).toBe(true);
  }).toPass();
}

// 今のページのまま、ヘッダーの「アカウント」を押して、ルーターの中で移ったことを確かめる(Issue #286)。
// ログインの Cookie を消す操作(退会、招待への同意)のあとに使う。その操作の完了のページへは、Server Actions の
// redirect() でルーターの中で移っているため、画面のスクリプトはすでに動いている。
export async function clickAccountInHeader(
  page: Page,
  landing: RegExp = /\/login\?next=%2Faccount%2Forders$/,
): Promise<void> {
  await page.evaluate(() => {
    (window as { sameDocument?: boolean }).sameDocument = true;
  });
  await page.getByRole("link", { name: "アカウント" }).click();
  await expect(page).toHaveURL(landing);
  expect(
    await page.evaluate(
      () => (window as { sameDocument?: boolean }).sameDocument === true,
    ),
  ).toBe(true);
}
