import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  currentMemberId,
  logIn,
  type LoginDeps,
  logOut,
} from "@/modules/account/login";
import {
  applyForRegistration,
  confirmRegistration,
  type RegistrationDeps,
} from "@/modules/account/registration";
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

// 会員の登録の申し込みから、メールのリンクで会員になるまでを、「会員とログイン」と「知らせ」をつないで確かめる(基本設計書の TST-002)。
// データベースは、ローカルの Supabase を使い、メール送信サービスだけを置き換える(TST-013、TST-015)。
// メールのリンクの働きは、置き換えたメール送信サービスが受け取ったリンクで確かめる(TST-021)。
// どのテストも、そのテストが作った記録だけを使う(TST-023)。

const db = createTestSupabase();
const password = "correct-horse-battery";

function registrationDeps(): RegistrationDeps {
  return {
    db,
    linkTokenSecret: testLinkTokenSecret,
    now: () => new Date(),
    newId: randomUUID,
  };
}

// 申し込み、知らせを送り、置き換えたメール送信サービスが受け取ったメールを返す。
async function applyAndReceiveMail(email: string) {
  const notificationId = await applyForRegistration(registrationDeps(), {
    email,
    password,
  });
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

// メールの本文から、登録の確認のリンクの値を取り出す。
function confirmationToken(text: string): string {
  const match = text.match(
    new RegExp(`${testSiteUrl}/signup/confirm\\?token=([A-Za-z0-9_-]+)`),
  );
  expect(match, "メールに、登録の確認のリンクがありません").not.toBeNull();
  return match?.[1] ?? "";
}

// パスワードでログインできるかを、別のクライアントで確かめる(ログインの状態を、テストのクライアントに残さない)。
async function canSignIn(email: string, pw: string): Promise<boolean> {
  const { error } = await createTestSupabase().auth.signInWithPassword({
    email,
    password: pw,
  });
  return error === null;
}

// サイトのログイン(ログインの状態の記録まで)の道具。Supabase の認証のクライアントは、求めごとに作る(src/lib/supabase/auth.ts と同じ)。
const loginDeps: LoginDeps = {
  createAuthClient: () => createTestSupabase(),
  db,
  createUserClient: createTestUserClient,
  linkTokenSecret: testLinkTokenSecret,
  now: () => new Date(),
  newId: randomUUID,
};

async function findMemberKind(email: string): Promise<string | null> {
  const { data, error } = await db.rpc("account_find_registration_target", {
    p_email: email,
  });
  if (error) {
    throw error;
  }
  return data.kind;
}

describe("会員の登録", () => {
  it("申し込み、メールのリンクで「登録を完了する」を押すと、会員になり、Supabase の認証で、申し込んだパスワードが使える(FR-139〜FR-141)", async () => {
    const email = uniqueEmail();

    const mail = await applyAndReceiveMail(email);

    expect(mail.to).toBe(email);
    const token = confirmationToken(mail.text);
    expect(await confirmRegistration({ db }, token)).toBe("confirmed");
    expect(await findMemberKind(email)).toBe("member");
    expect(await canSignIn(email, password)).toBe(true);
  });

  it("確認の前に申し込み直すと、前のメールのリンクでは会員にならず、新しいメールのリンクで会員になる(AUTH-019)", async () => {
    const email = uniqueEmail();

    const firstToken = confirmationToken(
      (await applyAndReceiveMail(email)).text,
    );
    const secondToken = confirmationToken(
      (await applyAndReceiveMail(email)).text,
    );

    expect(await confirmRegistration({ db }, firstToken)).toBe("not_found");
    expect(await findMemberKind(email)).toBe("pending");
    expect(await confirmRegistration({ db }, secondToken)).toBe("confirmed");
    expect(await findMemberKind(email)).toBe("member");
  });

  it("「登録を完了する」を押す前は、サイトにログインできず、押したあとは、ログインでき、ログアウトできる(FR-141、FR-145、AUTH-012)", async () => {
    const email = uniqueEmail();
    const token = confirmationToken((await applyAndReceiveMail(email)).text);

    // リンクを開く前(確認を待っている申し込み)は、パスワードが正しくても、パスワードの間違いと同じ結果になる。
    expect(await logIn(loginDeps, { email, password })).toEqual({
      status: "failed",
    });

    expect(await confirmRegistration({ db }, token)).toBe("confirmed");

    const result = await logIn(loginDeps, { email, password });
    if (result.status !== "logged_in") {
      throw new Error(`ログインできなかった: ${result.status}`);
    }
    const memberId = await currentMemberId(
      loginDeps,
      result.tokens.accessToken,
    );
    expect(memberId).not.toBeNull();

    await logOut(loginDeps, result.tokens.accessToken);
    expect(
      await currentMemberId(loginDeps, result.tokens.accessToken),
    ).toBeNull();
  });

  it("会員のメールアドレスで申し込むと、登録の確認のリンクではなく、ログインのページへのリンクのメールが届く(FR-144)", async () => {
    const member = await createMember(db);

    const mail = await applyAndReceiveMail(member.email);

    expect(mail.to).toBe(member.email);
    expect(mail.text).toContain(`${testSiteUrl}/login`);
    expect(mail.text).not.toContain("/signup/confirm");
    // 会員のパスワードは、申し込みで変わらない。
    expect(await canSignIn(member.email, password)).toBe(false);
  });
});
