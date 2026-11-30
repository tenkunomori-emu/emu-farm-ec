import { expect, test } from "@playwright/test";

import { createTestSupabase } from "../support/supabase";

// 会員の登録の申し込み(SCR-022)を、本番と同じビルドで、画面から確かめる(基本設計書の TST-003)。
// メールの中身は読まず、メールのリンクを開く流れは扱わない(TST-021)。
// 宛先は、Resend のテスト用の宛先にする。CI では、送ってよい宛先(MAIL_ALLOWED_RECIPIENTS)に、この宛先だけを置く(OPS-011)。
// 手元で動かすときは、.env.local の MAIL_ALLOWED_RECIPIENTS に、この宛先も入れる。
const email = "delivered+e2e-signup@resend.dev";

// since のあとに作られた、登録の確認の知らせが、送れたか(sent)、送らないと決めたか(skipped)、まだか(pending)を返す。
// サイトは、応答を返したあとに、アカウントを作り、メールを送る(FR-142)。テストは、その結果を、ローカルの Supabase の記録で読む。
// 前の実行で作った申し込みの知らせを読まないように、since より前のリンクは数えない。
async function registrationMailStatus(
  since: Date,
): Promise<"sent" | "skipped" | "pending"> {
  const db = createTestSupabase();
  const { data: target, error } = await db.rpc(
    "account_find_registration_target",
    { p_email: email },
  );
  if (error) {
    throw error;
  }
  if (target.kind !== "pending" || !target.auth_user_id) {
    return "pending";
  }
  const links = await db
    .from("expiring_links")
    .select("id")
    .eq("auth_user_id", target.auth_user_id)
    .gte("created_at", since.toISOString());
  if (links.error) {
    throw links.error;
  }
  const notifications = await db
    .from("sent_notifications")
    .select("sent_at, skipped_at")
    .in(
      "recipient_link_id",
      links.data.map((link) => link.id),
    );
  if (notifications.error) {
    throw notifications.error;
  }
  const [notification] = notifications.data;
  if (notification?.sent_at) {
    return "sent";
  }
  if (notification?.skipped_at) {
    return "skipped";
  }
  return "pending";
}

test("入力が正しければ、「確認のメールを送りました。」を示し、メールを送る(FR-139、FR-140、FR-142)", async ({
  page,
}) => {
  await page.goto("/signup");
  const submittedAt = new Date();

  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill("correct-horse-battery");
  await page
    .getByRole("checkbox", { name: "利用規約とプライバシーポリシーに同意する" })
    .check();
  await page.getByRole("button", { name: "登録を申し込む" }).click();

  await expect(page.getByRole("status")).toContainText(
    "確認のメールを送りました。",
  );
  // 送った日時は、メール送信サービスが受け付けたときだけ入る(IF-105)。
  // 待たないと、テストが終わってサイトが止まり、応答のあとの処理が途中で止まる。
  await expect
    .poll(() => registrationMailStatus(submittedAt), {
      message:
        "登録の確認のメールを送れませんでした。skipped のときは、MAIL_ALLOWED_RECIPIENTS にテストの宛先があるかを確かめてください",
      timeout: 15_000,
    })
    .toBe("sent");
});

test("入力に誤りがあれば、誤りの文を示し、入れた値を残す(FR-212)", async ({
  page,
}) => {
  await page.goto("/signup");

  await page.getByLabel("メールアドレス").fill("not-an-email");
  await page.getByLabel("パスワード").fill("short");
  await page.getByRole("button", { name: "登録を申し込む" }).click();

  await expect(
    page.getByText("メールアドレスの形が正しくありません。"),
  ).toBeVisible();
  await expect(page.getByText("パスワードが短すぎます。")).toBeVisible();
  await expect(
    page.getByText("利用規約とプライバシーポリシーに同意してください。"),
  ).toBeVisible();
  await expect(page.getByLabel("メールアドレス")).toHaveValue("not-an-email");
  await expect(page.getByRole("status")).toHaveCount(0);
});
