import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  createApplication,
  createMember,
  createStaff,
  testLinkTokenSecret,
  uniqueEmail,
} from "../../../tests/support/account-fixtures";
import {
  countAuthSessions,
  createTestSupabase,
  createTestUserClient,
} from "../../../tests/support/supabase";

import { createLinkToken } from "./link-token";
import { currentMemberId, logIn, type LoginDeps } from "./login";
import { loginThrottleKey, toByteaHex } from "./login-throttle";
import {
  checkPasswordResetLink,
  requestPasswordReset,
  type PasswordResetRequestDeps,
  resetPassword,
} from "./password-reset";

// パスワードの再設定とログインの制限を、ローカルの Supabase に接続して確かめる(TST-004)。
// どのテストも、そのテストが作った記録だけを使う(TST-023)。期限は、記録した日時を過去にして確かめる(TST-025)。
// Supabase の認証は、同じ送り元からのパスワードのログインを、ログインの状態の更新と合わせて数え、5分に150回(一度に30回まで)に
// 制限する(supabase/config.toml の token_refresh)。
// 間違いが10回続いた状態は、記録を直接作って確かめ、ログインの回数を増やさない。

const db = createTestSupabase();
const hour = 60 * 60 * 1000;
const oldPassword = "correct-horse-battery";
const newPassword = "new-staple-battery";

function requestDeps(): PasswordResetRequestDeps {
  return {
    db,
    linkTokenSecret: testLinkTokenSecret,
    now: () => new Date(),
    newId: randomUUID,
  };
}

const resetDeps = { db, linkTokenSecret: testLinkTokenSecret };

const loginDeps: LoginDeps = {
  createAuthClient: () => createTestSupabase(),
  db,
  createUserClient: createTestUserClient,
  linkTokenSecret: testLinkTokenSecret,
  now: () => new Date(),
  newId: randomUUID,
};

async function findResetLinks(authUserId: string) {
  const { data, error } = await db
    .from("expiring_links")
    .select("id, used_at, revoked_at, expires_at")
    .eq("auth_user_id", authUserId)
    .eq("purpose", "password_reset")
    .order("created_at");
  if (error) {
    throw error;
  }
  return data;
}

// 再設定を申し込み、メールのリンクの値を返す。
async function requestLink(email: string) {
  const notificationId = await requestPasswordReset(requestDeps(), email);
  if (!notificationId) {
    throw new Error("再設定の知らせが記録されなかった");
  }
  const { data, error } = await db
    .from("sent_notifications")
    .select("recipient_link_id")
    .eq("id", notificationId)
    .single();
  if (error || !data.recipient_link_id) {
    throw error ?? new Error("知らせに宛先のリンクがない");
  }
  return {
    notificationId,
    linkId: data.recipient_link_id,
    token: createLinkToken(testLinkTokenSecret, data.recipient_link_id),
  };
}

// リンクを出した日時と期限を、2時間前と1時間前にする(TST-025)。
async function expireLink(linkId: string): Promise<void> {
  const { error } = await db
    .from("expiring_links")
    .update({
      created_at: new Date(Date.now() - 2 * hour).toISOString(),
      expires_at: new Date(Date.now() - hour).toISOString(),
    })
    .eq("id", linkId);
  if (error) {
    throw error;
  }
}

// そのメールアドレスで、パスワードの間違いが10回続いた状態にする。
async function lockEmail(email: string): Promise<void> {
  const { error } = await db.from("login_throttles").upsert({
    email_key: toByteaHex(loginThrottleKey(testLinkTokenSecret, email)),
    password_failures: 10,
    last_password_failure_at: new Date().toISOString(),
  });
  if (error) {
    throw error;
  }
}

async function findThrottle(email: string) {
  const { data, error } = await db
    .from("login_throttles")
    .select("password_failures, reset_marker_hash")
    .eq("email_key", toByteaHex(loginThrottleKey(testLinkTokenSecret, email)))
    .maybeSingle();
  if (error) {
    throw error;
  }
  return data;
}

describe("requestPasswordReset", () => {
  it("会員のメールアドレスには、再設定のリンクと知らせを記録する(FR-149、IF-087)", async () => {
    const member = await createMember(db, { password: oldPassword });

    const { notificationId } = await requestLink(member.email);

    const { data, error } = await db
      .from("sent_notifications")
      .select("kind")
      .eq("id", notificationId)
      .single();
    if (error) {
      throw error;
    }
    expect(data.kind).toBe("password_reset");
    const links = await findResetLinks(member.authUserId);
    expect(links).toHaveLength(1);
  });

  it("管理者のメールアドレスにも、再設定のリンクと知らせを記録する(FR-149)", async () => {
    const staff = await createStaff(db, { password: oldPassword });

    await requestLink(staff.email);

    expect(await findResetLinks(staff.authUserId)).toHaveLength(1);
  });

  it("外したスタッフのメールアドレスには、何も記録しない(FR-205)", async () => {
    const removed = await createStaff(db, { removed: true });

    expect(await requestPasswordReset(requestDeps(), removed.email)).toBeNull();
    expect(await findResetLinks(removed.authUserId)).toEqual([]);
  });

  it("会員でないメールアドレスには、何も記録しない(FR-152)", async () => {
    const pending = await createApplication(db);

    expect(await requestPasswordReset(requestDeps(), uniqueEmail())).toBeNull();
    expect(await requestPasswordReset(requestDeps(), pending.email)).toBeNull();
    expect(await findResetLinks(pending.authUserId)).toEqual([]);
  });

  it("もう一度申し込むと、前のリンクは使えなくなる(AUTH-018)", async () => {
    const member = await createMember(db, { password: oldPassword });
    const first = await requestLink(member.email);
    const second = await requestLink(member.email);

    expect(await checkPasswordResetLink({ db }, first.token)).toBe("used");
    expect(await checkPasswordResetLink({ db }, second.token)).toBe("usable");
  });
});

describe("checkPasswordResetLink", () => {
  it("リンクを確かめても、使ったことにはしない(AUTH-017)", async () => {
    const member = await createMember(db, { password: oldPassword });
    const link = await requestLink(member.email);

    expect(await checkPasswordResetLink({ db }, link.token)).toBe("usable");
    expect(await checkPasswordResetLink({ db }, link.token)).toBe("usable");
  });

  it("期限を過ぎたリンクは expired、形の違う値と、ないリンクは not_found を返す(AUTH-016)", async () => {
    const member = await createMember(db, { password: oldPassword });
    const expired = await requestLink(member.email);
    await expireLink(expired.linkId);

    expect(await checkPasswordResetLink({ db }, expired.token)).toBe("expired");
    expect(await checkPasswordResetLink({ db }, "short")).toBe("not_found");
    expect(
      await checkPasswordResetLink(
        { db },
        createLinkToken(testLinkTokenSecret, randomUUID()),
      ),
    ).toBe("not_found");
  });
});

describe("resetPassword", () => {
  it("再設定した人のアカウントの種類を返す(会員は member、管理者は admin。AUTH-027、SCR-026)", async () => {
    const member = await createMember(db, { password: oldPassword });
    const staff = await createStaff(db, { password: oldPassword });
    const memberLink = await requestLink(member.email);
    const staffLink = await requestLink(staff.email);

    expect(
      await resetPassword(resetDeps, memberLink.token, newPassword),
    ).toMatchObject({ status: "reset", accountKind: "member" });
    expect(
      await resetPassword(resetDeps, staffLink.token, newPassword),
    ).toMatchObject({ status: "reset", accountKind: "admin" });
  });

  it("新しいパスワードでログインでき、前のパスワードではログインできない(FR-149)", async () => {
    const member = await createMember(db, { password: oldPassword });
    const link = await requestLink(member.email);

    const result = await resetPassword(resetDeps, link.token, newPassword);

    expect(result.status).toBe("reset");
    expect(
      (await logIn(loginDeps, { email: member.email, password: newPassword }))
        .status,
    ).toBe("logged_in");
    expect(
      (await logIn(loginDeps, { email: member.email, password: oldPassword }))
        .status,
    ).toBe("failed");
  });

  it("再設定の前からのログインの状態を、すべて終わらせる(FR-246、AUTH-031)", async () => {
    const member = await createMember(db, { password: oldPassword });
    const before = await logIn(loginDeps, {
      email: member.email,
      password: oldPassword,
    });
    if (before.status !== "logged_in") {
      throw new Error(`ログインできなかった: ${before.status}`);
    }
    const link = await requestLink(member.email);

    await resetPassword(resetDeps, link.token, newPassword);

    expect(
      await currentMemberId(loginDeps, before.tokens.accessToken),
    ).toBeNull();
    expect(await countAuthSessions(member.authUserId)).toBe(0);
  });

  it("リンクは一度だけ使える(FR-150)", async () => {
    const member = await createMember(db, { password: oldPassword });
    const link = await requestLink(member.email);

    expect(
      (await resetPassword(resetDeps, link.token, newPassword)).status,
    ).toBe("reset");
    expect(await resetPassword(resetDeps, link.token, oldPassword)).toEqual({
      status: "used",
    });
    expect(
      (await logIn(loginDeps, { email: member.email, password: newPassword }))
        .status,
    ).toBe("logged_in");
  });

  it("期限を過ぎたリンクでは、パスワードを変えない(FR-151)", async () => {
    const member = await createMember(db, { password: oldPassword });
    const link = await requestLink(member.email);
    await expireLink(link.linkId);

    expect(await resetPassword(resetDeps, link.token, newPassword)).toEqual({
      status: "expired",
    });
    expect(
      (await logIn(loginDeps, { email: member.email, password: oldPassword }))
        .status,
    ).toBe("logged_in");
  });

  it("リンクを出したあとに退会した会員は、再設定できない", async () => {
    const member = await createMember(db, { password: oldPassword });
    const link = await requestLink(member.email);
    const { error } = await db
      .from("members")
      .update({ withdrawn_at: new Date().toISOString() })
      .eq("id", member.memberId);
    if (error) {
      throw error;
    }

    expect(await resetPassword(resetDeps, link.token, newPassword)).toEqual({
      status: "not_found",
    });
  });
});

describe("ログインの制限", () => {
  it("パスワードの間違いを、入れられたメールアドレスごとに数える(AUTH-026)", async () => {
    const member = await createMember(db, { password: oldPassword });

    expect(
      await logIn(loginDeps, {
        email: member.email,
        password: "wrong-password",
      }),
    ).toEqual({ status: "failed" });

    expect((await findThrottle(member.email))?.password_failures).toBe(1);
  });

  it("10回続けて間違えたメールアドレスは、正しいパスワードでもログインできない(AUTH-026)", async () => {
    const member = await createMember(db, { password: oldPassword });
    await lockEmail(member.email);

    expect(
      await logIn(loginDeps, { email: member.email, password: oldPassword }),
    ).toEqual({ status: "locked" });
  });

  it("アカウントのないメールアドレスも、同じに止める(登録されているかを分からないようにする)", async () => {
    const email = uniqueEmail();
    await lockEmail(email);

    expect(await logIn(loginDeps, { email, password: oldPassword })).toEqual({
      status: "locked",
    });
  });

  it("ログインに成功すると、数を0に戻す", async () => {
    const member = await createMember(db, { password: oldPassword });
    await logIn(loginDeps, { email: member.email, password: "wrong-password" });

    await logIn(loginDeps, { email: member.email, password: oldPassword });

    expect((await findThrottle(member.email))?.password_failures).toBe(0);
  });

  it("再設定を終えたブラウザは、そのあとに間違いが続いても、新しいパスワードでログインできる(AUTH-027、NFR-013)", async () => {
    const member = await createMember(db, { password: oldPassword });
    await lockEmail(member.email);
    const link = await requestLink(member.email);

    const result = await resetPassword(resetDeps, link.token, newPassword);
    if (result.status !== "reset") {
      throw new Error(`再設定できなかった: ${result.status}`);
    }
    expect((await findThrottle(member.email))?.password_failures).toBe(0);

    // 他人が、再設定のあとに間違いを続けた。
    await lockEmail(member.email);
    expect(
      await logIn(loginDeps, { email: member.email, password: newPassword }),
    ).toEqual({ status: "locked" });

    const withMarker = await logIn(loginDeps, {
      email: member.email,
      password: newPassword,
      resetMarker: result.marker,
    });
    expect(withMarker).toMatchObject({
      status: "logged_in",
      resetMarkerUsed: true,
    });
    // 会員は、ログインを終えたため、印は使えなくなる。
    expect((await findThrottle(member.email))?.reset_marker_hash).toBeNull();
  });
});
