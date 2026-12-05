import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import Stripe from "stripe";

import { createLinkToken, hashLinkToken } from "@/modules/account/link-token";

import {
  createMember,
  createStaff,
  uniqueEmail,
} from "../support/account-fixtures";
import { createTestSupabase } from "../support/supabase";
import { totpCode } from "../support/totp";

// 招待への同意と、生産者の役割(SCR-032。TRN-034、FR-002、FR-003、FR-147、FR-212、FR-229、FR-236、FR-253、FR-255)を、
// 本番と同じビルドで、画面から確かめる(基本設計書の TST-003)。メールの中身は読まない(TST-021)。
// 招待とリンクは、データベースに直接作る(招待を送る画面は、tests/e2e/producer-invitation.spec.ts で確かめる)。
// 招待した管理者は、スタッフで作る。オーナーは1人だけのため、ほかのテストと同時に動くテストでは作らない(TST-023)。
// 同意すると、サイトが、生産者の Stripe のアカウントをサンドボックスに作る(IF-009)。テストは、作られたアカウントを確かめ、
// テストが作ったものとして閉じる(TST-023、TST-024)。

const password = "correct-horse-battery";
const hour = 60 * 60 * 1000;

test.use({ actionTimeout: 10_000 });

function linkTokenSecret(): string {
  const secret = process.env.LINK_TOKEN_SECRET;
  if (!secret) {
    throw new Error("環境変数 LINK_TOKEN_SECRET が設定されていません");
  }
  return secret;
}

// まだ受けられていない招待と、そのリンクを作り、招待を受ける画面の URL を返す。expired のときは、期限を過ぎたリンクにする。
async function createInvitation(
  email: string,
  options: { expired?: boolean } = {},
): Promise<string> {
  const db = createTestSupabase();
  const staff = await createStaff(db);
  const { data: invitation, error } = await db
    .from("producer_invitations")
    .insert({ email, invited_by_admin_id: staff.adminId })
    .select("id")
    .single();
  if (error) {
    throw error;
  }
  const linkId = randomUUID();
  const token = createLinkToken(linkTokenSecret(), linkId);
  const createdAt = options.expired
    ? new Date(Date.now() - 2 * hour)
    : new Date();
  const { error: linkError } = await db.from("expiring_links").insert({
    id: linkId,
    purpose: "producer_invitation",
    producer_invitation_id: invitation.id,
    token_hash: `\\x${hashLinkToken(token).toString("hex")}`,
    created_at: createdAt.toISOString(),
    expires_at: new Date(createdAt.getTime() + hour).toISOString(),
  });
  if (linkError) {
    throw linkError;
  }
  return `/producer-invitation?token=${token}`;
}

// 会員の生産者の id を返す。
async function producerIdOfMember(memberId: string): Promise<string> {
  const { data, error } = await createTestSupabase()
    .from("producers")
    .select("id")
    .eq("member_id", memberId)
    .single();
  if (error) {
    throw error;
  }
  return data.id;
}

// メールアドレスの会員の id を返す。
async function memberIdOfEmail(email: string): Promise<string> {
  const db = createTestSupabase();
  const { data: target, error: targetError } = await db.rpc(
    "account_find_registration_target",
    { p_email: email },
  );
  if (targetError) {
    throw targetError;
  }
  const { data, error } = await db
    .from("members")
    .select("id")
    .eq("auth_user_id", target.auth_user_id ?? "")
    .single();
  if (error) {
    throw error;
  }
  return data.id;
}

// 同意のあと、生産者の Stripe のアカウントが作られ、ウェブサイトの項目に値が入っていることを確かめ(IF-009)、
// そのアカウントを閉じる。サイトは、応答を返したあとにアカウントを作るため、ID が記録されるまで待つ。
async function expectStripeAccountCreatedAndClose(
  memberId: string,
): Promise<void> {
  const producerId = await producerIdOfMember(memberId);
  const db = createTestSupabase();
  let accountId: string | null = null;
  await expect
    .poll(
      async () => {
        const { data, error } = await db
          .from("producers")
          .select("stripe_account_id")
          .eq("id", producerId)
          .single();
        if (error) {
          throw error;
        }
        accountId = data.stripe_account_id;
        return accountId;
      },
      { timeout: 30_000 },
    )
    .toMatch(/^acct_/);

  const key = process.env.STRIPE_SECRET_KEY ?? "";
  expect(
    key.startsWith("sk_test_"),
    "STRIPE_SECRET_KEY がサンドボックスの鍵ではありません",
  ).toBe(true);
  const stripe = new Stripe(key);
  const id = accountId ?? "";
  const account = await stripe.v2.core.accounts.retrieve(id, {
    include: ["defaults"],
  });
  try {
    // ダッシュボードなし、Stripe の手数料は生産者、マイナス残高の責任は Stripe(FR-007〜FR-009)。
    expect(account.dashboard).toBe("none");
    expect(account.defaults?.responsibilities).toEqual({
      fees_collector: "stripe",
      losses_collector: "stripe",
      requirements_collector: "stripe",
    });
    expect(account.metadata?.producer_id).toBe(producerId);
    // 手元と CI では、ウェブサイトに Stripe のテスト用の値を入れる(IF-009)。生産者のページの URL の形は、単体テストで確かめる。
    expect(account.defaults?.profile?.business_url).toBe(
      "https://accessible.stripe.com",
    );
  } finally {
    await stripe.v2.core.accounts.close(id, {
      applied_configurations: account.applied_configurations,
    });
  }
}

// 会員のログインのページでログインする。生産者の役割を持つ会員は、2段階目の画面(SCR-025)に移る(FR-147、FR-236)。
async function logIn(page: Page, email: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログインする" }).click();
}

// 手段を登録するためのリンク(FR-247)から、最初の手段を登録して、2段階目を終える。
async function enrollFirstFactor(page: Page, email: string): Promise<void> {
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
}

test("会員が招待に同意すると生産者になり、Stripe のアカウントが作られ、ログインで2段階認証の設定を求められ、退会できない(FR-002、FR-005、FR-147、FR-253、TRN-041)", async ({
  page,
}) => {
  const db = createTestSupabase();
  const member = await createMember(db, { password });
  await logIn(page, member.email);
  await expect(
    page.getByRole("heading", { level: 1, name: "注文の履歴" }),
  ).toBeVisible();

  await page.goto(await createInvitation(member.email));
  await expect(page.getByText(member.email)).toBeVisible();
  await expect(page.getByLabel("パスワード", { exact: true })).toHaveCount(0);

  // 生産者向けの利用規約に同意しないと、登録しない(FR-002)。
  const submit = page.getByRole("button", {
    name: "同意して、生産者として登録する",
  });
  await submit.click();
  await expect(page.getByText("利用規約に同意してください。")).toBeVisible();

  await page
    .getByRole("checkbox", { name: "利用規約(生産者向け)に同意する" })
    .check();
  await submit.click();
  await expect(page).toHaveURL(/\/producer-invitation\/done$/);
  await expectStripeAccountCreatedAndClose(member.memberId);

  // 役割が付くと、このブラウザのログインも終わっている(FR-253)。
  await page.goto("/account/orders");
  await expect(page).toHaveURL(/\/login/);

  await logIn(page, member.email);
  await expect(page).toHaveURL(/\/second-factor(\?|$)/);
  await enrollFirstFactor(page, member.email);

  await page.goto("/account/withdraw");
  await expect(
    page.getByText(
      "生産者として登録しているアカウントは、今は退会できません。",
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "退会する" })).toHaveCount(0);
});

test("会員でない人は、パスワードを決め、規約に同意すると、会員のアカウントが作られて生産者になり、Stripe のアカウントが作られる(FR-003、FR-005、FR-212、FR-255)", async ({
  page,
}) => {
  const email = uniqueEmail();
  const invitationUrl = await createInvitation(email);
  await page.goto(invitationUrl);
  await expect(page.getByText(email)).toBeVisible();

  const submit = page.getByRole("button", {
    name: "同意して、生産者として登録する",
  });
  await page.getByLabel("パスワード", { exact: true }).fill(password);
  await page
    .getByRole("checkbox", { name: "利用規約(生産者向け)に同意する" })
    .check();
  // 購入者向けの利用規約とプライバシーポリシーに同意しないと、アカウントを作らない(FR-212)。
  await submit.click();
  await expect(page.getByText("利用規約に同意してください。")).toBeVisible();

  await page.getByLabel("パスワード", { exact: true }).fill(password);
  await page
    .getByRole("checkbox", {
      name: "利用規約(購入者向け)とプライバシーポリシーに同意する",
    })
    .check();
  await submit.click();
  await expect(page).toHaveURL(/\/producer-invitation\/done$/);
  await expectStripeAccountCreatedAndClose(await memberIdOfEmail(email));

  await logIn(page, email);
  await expect(page).toHaveURL(/\/second-factor(\?|$)/);

  // 一度使ったリンクは、もう使えない(FR-217)。
  await page.goto(invitationUrl);
  await expect(
    page.getByText("この招待は、すでに受けられています。"),
  ).toBeVisible();
});

test("期限の過ぎたリンクのページから、新しいリンクを送らせられる(FR-229)", async ({
  page,
}) => {
  await page.goto(await createInvitation(uniqueEmail(), { expired: true }));
  await expect(page.getByText("リンクの期限が過ぎています。")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "同意して、生産者として登録する" }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "新しいリンクを送る" }).click();
  await expect(
    page.getByText("新しいリンクのメールを送りました。"),
  ).toBeVisible();
});

test("ページの下に、規約へのリンクがある(SCR-013〜SCR-015)", async ({
  page,
}) => {
  await page.goto("/");
  const footer = page.getByRole("navigation", { name: "規約" });
  await footer.getByRole("link", { name: "利用規約(生産者向け)" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "利用規約(生産者向け)" }),
  ).toBeVisible();
});
