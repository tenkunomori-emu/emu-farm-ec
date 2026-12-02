import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { logIn, type LoginDeps } from "@/modules/account/login";
import {
  checkPasswordResetLink,
  requestPasswordReset,
  resetPassword,
} from "@/modules/account/password-reset";
import { sendNotification } from "@/modules/notification/send";

import {
  createMember,
  testLinkTokenSecret,
  uniqueEmail,
} from "../support/account-fixtures";
import {
  createTestNotificationDeps,
  fakeMailSender,
  testSiteUrl,
} from "../support/notification";
import { createTestSupabase, createTestUserClient } from "../support/supabase";

// パスワードの再設定の申し込みから、メールのリンクで新しいパスワードを決め、ログインするまでを、
// 「会員とログイン」と「知らせ」をつないで確かめる(基本設計書の TST-002)。
// メールのリンクの働きは、置き換えたメール送信サービスが受け取ったリンクで確かめる(TST-021)。
// どのテストも、そのテストが作った記録だけを使う(TST-023)。

const db = createTestSupabase();
const oldPassword = "correct-horse-battery";
const newPassword = "new-staple-battery";

const loginDeps: LoginDeps = {
  createAuthClient: () => createTestSupabase(),
  db,
  createUserClient: createTestUserClient,
  linkTokenSecret: testLinkTokenSecret,
  now: () => new Date(),
  newId: randomUUID,
};

const requestDeps = {
  db,
  linkTokenSecret: testLinkTokenSecret,
  now: () => new Date(),
  newId: randomUUID,
};

const resetDeps = { db, linkTokenSecret: testLinkTokenSecret };

// 申し込み、知らせを送り、置き換えたメール送信サービスが受け取ったメールを返す。
async function requestAndReceiveMail(email: string) {
  const notificationId = await requestPasswordReset(requestDeps, email);
  expect(notificationId).not.toBeNull();

  const { mailSender, delivered } = fakeMailSender();
  const deps = createTestNotificationDeps(db, {
    mailSender,
    allowedRecipients: [email],
  });
  expect(await sendNotification(deps, notificationId ?? "")).toBe("sent");
  expect(delivered).toHaveLength(1);
  return delivered[0].mail;
}

// メールの本文から、新しいパスワードを決めるページのリンクの値を取り出す。
function resetToken(text: string): string {
  const match = text.match(
    new RegExp(
      `${testSiteUrl}/password-reset/confirm\\?token=([A-Za-z0-9_-]+)`,
    ),
  );
  expect(match, "メールに、再設定のリンクがありません").not.toBeNull();
  return match?.[1] ?? "";
}

describe("パスワードの再設定", () => {
  it("申し込むと、登録したメールアドレスにリンクが届き、リンクから新しいパスワードを決めて、ログインできる(FR-149)", async () => {
    const member = await createMember(db, { password: oldPassword });

    const mail = await requestAndReceiveMail(member.email);

    expect(mail.to).toBe(member.email);
    const token = resetToken(mail.text);
    expect(await checkPasswordResetLink({ db }, token)).toBe("usable");
    expect((await resetPassword(resetDeps, token, newPassword)).status).toBe(
      "reset",
    );
    expect(
      (await logIn(loginDeps, { email: member.email, password: newPassword }))
        .status,
    ).toBe("logged_in");
  });

  it("メールのリンクは一度だけ使え、使ったあとは、もう使えない(FR-150)", async () => {
    const member = await createMember(db, { password: oldPassword });
    const token = resetToken((await requestAndReceiveMail(member.email)).text);

    await resetPassword(resetDeps, token, newPassword);

    expect(await checkPasswordResetLink({ db }, token)).toBe("used");
    expect(await resetPassword(resetDeps, token, oldPassword)).toEqual({
      status: "used",
    });
  });

  it("もう一度申し込むと、前のメールのリンクは使えず、新しいメールのリンクだけが使える(AUTH-018)", async () => {
    const member = await createMember(db, { password: oldPassword });
    const first = resetToken((await requestAndReceiveMail(member.email)).text);
    const second = resetToken((await requestAndReceiveMail(member.email)).text);

    expect(await resetPassword(resetDeps, first, newPassword)).toEqual({
      status: "used",
    });
    expect((await resetPassword(resetDeps, second, newPassword)).status).toBe(
      "reset",
    );
  });

  it("登録されていないメールアドレスでは、知らせを記録せず、メールは出ない(FR-152)", async () => {
    expect(await requestPasswordReset(requestDeps, uniqueEmail())).toBeNull();
  });
});
