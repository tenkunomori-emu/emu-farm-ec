import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  currentMemberId,
  logIn,
  type LoginDeps,
} from "@/modules/account/login";
import {
  applyForRegistration,
  confirmRegistration,
  type RegistrationDeps,
} from "@/modules/account/registration";
import { withdrawMember } from "@/modules/account/withdrawal";
import { sendNotification } from "@/modules/notification/send";

import { createMember, testLinkTokenSecret } from "../support/account-fixtures";
import {
  createTestNotificationDeps,
  fakeMailSender,
  findNotification,
  testSiteUrl,
} from "../support/notification";
import { createTestSupabase, createTestUserClient } from "../support/supabase";

// 会員の退会(FR-157、FR-161、FR-162、IF-106)を、「会員とログイン」と「知らせ」をつないで確かめる(基本設計書の TST-002)。
// データベースは、ローカルの Supabase を使い、メール送信サービスだけを置き換える(TST-013、TST-015)。
// メールのリンクの働きは、置き換えたメール送信サービスが受け取ったリンクで確かめる(TST-021)。
// どのテストも、そのテストが作った記録だけを使う(TST-023)。

const db = createTestSupabase();
const password = "correct-horse-battery";

const registrationDeps: RegistrationDeps = {
  db,
  linkTokenSecret: testLinkTokenSecret,
  now: () => new Date(),
  newId: randomUUID,
};

// サイトのログイン(ログインの状態の記録まで)の道具。Supabase の認証のクライアントは、求めごとに作る(src/lib/supabase/auth.ts と同じ)。
const loginDeps: LoginDeps = {
  createAuthClient: () => createTestSupabase(),
  db,
  createUserClient: createTestUserClient,
  linkTokenSecret: testLinkTokenSecret,
  now: () => new Date(),
  newId: randomUUID,
};

const withdrawalDeps = {
  createAuthClient: () => createTestSupabase(),
  db,
  createUserClient: createTestUserClient,
  linkTokenSecret: testLinkTokenSecret,
};

async function logInAs(email: string, pw: string): Promise<string> {
  const result = await logIn(loginDeps, { email, password: pw });
  if (result.status !== "logged_in") {
    throw new Error(`ログインできなかった: ${result.status}`);
  }
  return result.tokens.accessToken;
}

// ログインして、退会する。
async function withdraw(email: string): Promise<void> {
  const accessToken = await logInAs(email, password);
  expect(await withdrawMember(withdrawalDeps, accessToken, password)).toEqual({
    status: "withdrawn",
  });
}

// メールの本文から、登録の確認のリンクの値を取り出す。
function confirmationToken(text: string): string {
  const match = text.match(
    new RegExp(`${testSiteUrl}/signup/confirm\\?token=([A-Za-z0-9_-]+)`),
  );
  expect(match, "メールに、登録の確認のリンクがありません").not.toBeNull();
  return match?.[1] ?? "";
}

async function findMember(memberId: string) {
  const { data, error } = await db
    .from("members")
    .select("auth_user_id, withdrawn_at")
    .eq("id", memberId)
    .single();
  if (error) {
    throw error;
  }
  return data;
}

describe("会員の退会", () => {
  it("退会の前に記録した、まだ送っていない知らせは、退会のあとに送らず、送らないと決めた日時を記録する(IF-106)", async () => {
    const member = await createMember(db, { password });
    // 会員のメールアドレスでの申し込みは、すでに登録されている知らせ(IF-086)を記録する。送る前に退会する。
    const notificationId = await applyForRegistration(registrationDeps, {
      email: member.email,
      password: "another-password-123",
    });
    expect(notificationId).not.toBeNull();

    await withdraw(member.email);

    const { mailSender, delivered } = fakeMailSender();
    const deps = createTestNotificationDeps(db, {
      mailSender,
      allowedRecipients: [member.email],
    });
    expect(await sendNotification(deps, notificationId ?? "")).toBe(
      "no_longer_needed",
    );
    expect(delivered).toHaveLength(0);
    expect(
      (await findNotification(db, notificationId ?? "")).skipped_at,
    ).not.toBeNull();
  });

  it("退会したあと、同じメールアドレスで申し込むと、登録の確認のメールが届き、リンクで新しい会員になる。前の会員の行は、退会したまま残る(FR-161、FR-162)", async () => {
    const member = await createMember(db, { password });
    await withdraw(member.email);

    const newPassword = "new-member-password-456";
    const notificationId = await applyForRegistration(registrationDeps, {
      email: member.email,
      password: newPassword,
    });
    expect(notificationId).not.toBeNull();
    const { mailSender, delivered } = fakeMailSender();
    const deps = createTestNotificationDeps(db, {
      mailSender,
      allowedRecipients: [member.email],
    });
    expect(await sendNotification(deps, notificationId ?? "")).toBe("sent");
    expect(delivered).toHaveLength(1);
    expect(delivered[0].mail.to).toBe(member.email);

    const token = confirmationToken(delivered[0].mail.text);
    expect(await confirmRegistration({ db }, token)).toBe("confirmed");

    const accessToken = await logInAs(member.email, newPassword);
    const newMemberId = await currentMemberId(loginDeps, accessToken);
    expect(newMemberId).not.toBeNull();
    expect(newMemberId).not.toBe(member.memberId);
    // 前の会員の行は、退会したまま残り、アカウントを指さない(AUTH-034)。
    const previous = await findMember(member.memberId);
    expect(previous.withdrawn_at).not.toBeNull();
    expect(previous.auth_user_id).toBeNull();
  });
});
