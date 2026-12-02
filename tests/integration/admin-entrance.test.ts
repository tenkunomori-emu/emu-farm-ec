import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  currentLoginStatus,
  currentMemberId,
  logIn,
  type LoginDeps,
  logOut,
} from "@/modules/account/login";
import { applyForRegistration } from "@/modules/account/registration";
import { sendNotification } from "@/modules/notification/send";

import {
  createMember,
  createStaff,
  testLinkTokenSecret,
} from "../support/account-fixtures";
import {
  createTestNotificationDeps,
  fakeMailSender,
} from "../support/notification";
import { createTestSupabase, createTestUserClient } from "../support/supabase";

// 管理者の入口(SCR-044)と、管理者のメールアドレスでの会員の登録の申し込み(FR-143)を、
// 「会員とログイン」「管理者の機能」「知らせ」をつないで確かめる(基本設計書の TST-002)。
// データベースは、ローカルの Supabase を使い、メール送信サービスだけを置き換える(TST-013、TST-015)。
// 管理者は、スタッフで作る。オーナーは1人だけのため、ほかのテストと同時に動くテストでは作らない(TST-023)。

const db = createTestSupabase();
const password = "correct-horse-battery";

const loginDeps: LoginDeps = {
  createAuthClient: () => createTestSupabase(),
  db,
  createUserClient: createTestUserClient,
  linkTokenSecret: testLinkTokenSecret,
  now: () => new Date(),
  newId: randomUUID,
};

// パスワードでログインできるかを、別のクライアントで確かめる(ログインの状態を、テストのクライアントに残さない)。
async function canSignIn(email: string, pw: string): Promise<boolean> {
  const { error } = await createTestSupabase().auth.signInWithPassword({
    email,
    password: pw,
  });
  return error === null;
}

describe("管理者の入口", () => {
  it("管理者は、管理者の入口でパスワードを確かめるとログインの途中になり、会員の入口からはログインできない(FR-146、AUTH-011、AUTH-012、AUTH-023)", async () => {
    const staff = await createStaff(db, { password });

    const result = await logIn(
      loginDeps,
      { email: staff.email, password },
      "admin",
    );
    if (result.status !== "logged_in") {
      throw new Error(`ログインできなかった: ${result.status}`);
    }
    // 2段階目を終えるまでは、ログインの途中で、管理者の画面は開けない(AUTH-013)。
    expect(
      await currentLoginStatus(loginDeps, result.tokens.accessToken),
    ).toEqual({ status: "second_factor_required", accountKind: "admin" });
    expect(
      await currentMemberId(loginDeps, result.tokens.accessToken),
    ).toBeNull();

    await logOut(loginDeps, result.tokens.accessToken);
    expect(
      await currentLoginStatus(loginDeps, result.tokens.accessToken),
    ).toBeNull();

    expect(
      await logIn(loginDeps, { email: staff.email, password }, "member"),
    ).toEqual({ status: "failed" });
  });

  it("会員は、管理者の入口からログインできず、パスワードの間違いと同じ結果になる(FR-146、AUTH-012)", async () => {
    const member = await createMember(db, { password });

    expect(
      await logIn(loginDeps, { email: member.email, password }, "admin"),
    ).toEqual({ status: "failed" });
  });

  it("管理者のメールアドレスで会員の登録を申し込むと、会員に登録できないメールが届き、管理者のアカウントとパスワードは変わらない(FR-143、IF-085)", async () => {
    const staff = await createStaff(db, { password });

    const notificationId = await applyForRegistration(
      {
        db,
        linkTokenSecret: testLinkTokenSecret,
        now: () => new Date(),
        newId: randomUUID,
      },
      { email: staff.email, password: "other-staple-battery" },
    );
    expect(notificationId).not.toBeNull();

    const { mailSender, delivered } = fakeMailSender();
    const deps = createTestNotificationDeps(db, {
      mailSender,
      allowedRecipients: [staff.email],
    });
    expect(await sendNotification(deps, notificationId ?? "")).toBe("sent");
    expect(delivered).toHaveLength(1);
    expect(delivered[0].mail.to).toBe(staff.email);
    expect(delivered[0].mail.text).toContain("会員に登録できません");
    expect(delivered[0].mail.text).not.toContain("/signup/confirm");

    // 管理者のアカウントは消えず、パスワードも、申し込みで変わらない。
    const { data, error } = await db
      .from("admins")
      .select("id")
      .eq("id", staff.adminId)
      .maybeSingle();
    expect(error).toBeNull();
    expect(data).not.toBeNull();
    expect(await canSignIn(staff.email, password)).toBe(true);
    expect(await canSignIn(staff.email, "other-staple-battery")).toBe(false);
  });
});
