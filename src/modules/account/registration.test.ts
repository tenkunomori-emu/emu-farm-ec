import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  createApplication,
  createAuthUser,
  createMember,
  createStaff,
  testLinkTokenSecret,
  uniqueEmail,
} from "../../../tests/support/account-fixtures";
import { createTestSupabase } from "../../../tests/support/supabase";

import { createLinkToken, hashLinkToken } from "./link-token";
import {
  applyForRegistration,
  confirmRegistration,
  type RegistrationDeps,
  validateRegistrationApplication,
} from "./registration";

// 会員の登録の申し込みを、ローカルの Supabase に接続して確かめる(TST-004)。
// どのテストも、そのテストが作った記録だけを使う(TST-023)。

const db = createTestSupabase();
const hour = 60 * 60 * 1000;
const password = "correct-horse-battery";

function deps(now: Date = new Date()): RegistrationDeps {
  return {
    db,
    linkTokenSecret: testLinkTokenSecret,
    now: () => now,
    newId: randomUUID,
  };
}

async function findTarget(email: string) {
  const { data, error } = await db.rpc("account_find_registration_target", {
    p_email: email,
  });
  if (error) {
    throw error;
  }
  return data;
}

async function findLinks(authUserId: string) {
  const { data, error } = await db
    .from("expiring_links")
    .select("id, purpose, token_hash, expires_at, used_at, revoked_at")
    .eq("auth_user_id", authUserId);
  if (error) {
    throw error;
  }
  return data;
}

async function findNotification(id: string) {
  const { data, error } = await db
    .from("sent_notifications")
    .select("kind, recipient_link_id, recipient_member_id, sent_at")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    throw error;
  }
  return data;
}

// パスワードでログインできるかを、別のクライアントで確かめる(ログインの状態を、テストのクライアントに残さない)。
async function canSignIn(email: string, pw: string): Promise<boolean> {
  const { error } = await createTestSupabase().auth.signInWithPassword({
    email,
    password: pw,
  });
  return error === null;
}

describe("validateRegistrationApplication", () => {
  const valid = {
    email: "user@example.com",
    password: "12345678",
    agreedToTerms: true,
  };

  it("メールアドレス、8文字以上のパスワード、同意があれば、受け付ける", () => {
    expect(validateRegistrationApplication(valid)).toEqual({
      ok: true,
      application: { email: "user@example.com", password: "12345678" },
    });
  });

  it("メールアドレスは、前後の空白を除き、小文字にそろえる", () => {
    expect(
      validateRegistrationApplication({
        ...valid,
        email: "  User@Example.COM ",
      }),
    ).toMatchObject({ ok: true, application: { email: "user@example.com" } });
  });

  it.each(["", "user", "user@", "@example.com", "user@example", "a b@c.jp"])(
    "メールアドレスの形でない値(%j)は、受け付けない",
    (email) => {
      expect(validateRegistrationApplication({ ...valid, email })).toEqual({
        ok: false,
        errors: ["email_invalid"],
      });
    },
  );

  it("7文字のパスワードは、受け付けない", () => {
    expect(
      validateRegistrationApplication({ ...valid, password: "1234567" }),
    ).toEqual({ ok: false, errors: ["password_too_short"] });
  });

  it("パスワードは、72バイトまで受け付け、73バイトは受け付けない", () => {
    expect(
      validateRegistrationApplication({ ...valid, password: "a".repeat(72) })
        .ok,
    ).toBe(true);
    expect(
      validateRegistrationApplication({ ...valid, password: "a".repeat(73) }),
    ).toEqual({ ok: false, errors: ["password_too_long"] });
    // 日本語は、1文字が3バイト。
    expect(
      validateRegistrationApplication({ ...valid, password: "あ".repeat(25) }),
    ).toEqual({ ok: false, errors: ["password_too_long"] });
  });

  it("パスワードの文字の種類は、問わない", () => {
    expect(
      validateRegistrationApplication({ ...valid, password: "aaaaaaaa" }).ok,
    ).toBe(true);
  });

  it("同意がなければ、受け付けない(FR-212)", () => {
    expect(
      validateRegistrationApplication({ ...valid, agreedToTerms: false }),
    ).toEqual({ ok: false, errors: ["terms_not_agreed"] });
  });

  it("誤りは、すべて返す", () => {
    expect(
      validateRegistrationApplication({
        email: "user",
        password: "short",
        agreedToTerms: false,
      }),
    ).toEqual({
      ok: false,
      errors: ["email_invalid", "password_too_short", "terms_not_agreed"],
    });
  });
});

describe("applyForRegistration", () => {
  it("新しいメールアドレスでは、アカウントを作り、1時間の期限のリンクと、登録の確認の知らせを記録する(FR-139、FR-140)", async () => {
    const email = uniqueEmail();
    const now = new Date();

    const notificationId = await applyForRegistration(deps(now), {
      email,
      password,
    });

    const target = await findTarget(email);
    // 会員は、登録の確認のときに作る(FR-141、AUTH-019)。
    expect(target.kind).toBe("pending");
    const links = await findLinks(target.auth_user_id ?? "");
    expect(links).toHaveLength(1);
    expect(links[0].purpose).toBe("registration_confirmation");
    expect(new Date(links[0].expires_at)).toEqual(
      new Date(now.getTime() + hour),
    );
    expect(links[0].used_at).toBeNull();
    // データベースが持つのは、リンクの値から求めた、元に戻せない値だけである(AUTH-015)。
    const token = createLinkToken(testLinkTokenSecret, links[0].id);
    expect(links[0].token_hash).toBe(
      `\\x${hashLinkToken(token).toString("hex")}`,
    );
    expect(await findNotification(notificationId ?? "")).toEqual({
      kind: "registration_confirmation",
      recipient_link_id: links[0].id,
      recipient_member_id: null,
      sent_at: null,
    });
    expect(await canSignIn(email, password)).toBe(true);
  });

  it("確認を待っている申し込みと同じメールアドレスでは、前のアカウント、リンク、知らせを消して、作り直す(AUTH-019)", async () => {
    const previous = await createApplication(db);

    const notificationId = await applyForRegistration(deps(), {
      email: previous.email,
      password,
    });

    const target = await findTarget(previous.email);
    expect(target.kind).toBe("pending");
    expect(target.auth_user_id).not.toBe(previous.authUserId);
    expect(await findLinks(previous.authUserId)).toEqual([]);
    expect(await findNotification(previous.notificationId)).toBeNull();
    expect(await findLinks(target.auth_user_id ?? "")).toHaveLength(1);
    expect(await findNotification(notificationId ?? "")).toMatchObject({
      kind: "registration_confirmation",
    });
    // パスワードは、あとの申し込みのものになる。
    expect(await canSignIn(previous.email, password)).toBe(true);
  });

  it("会員のメールアドレスでは、アカウントを作らず、すでに登録されている知らせを記録する(FR-144)", async () => {
    const member = await createMember(db);

    const notificationId = await applyForRegistration(deps(), {
      email: member.email,
      password,
    });

    expect(await findNotification(notificationId ?? "")).toEqual({
      kind: "already_registered",
      recipient_link_id: null,
      recipient_member_id: member.memberId,
      sent_at: null,
    });
    const target = await findTarget(member.email);
    expect(target).toMatchObject({
      kind: "member",
      auth_user_id: member.authUserId,
    });
    expect(await findLinks(member.authUserId)).toEqual([]);
    // 会員のパスワードは、変わらない。
    expect(await canSignIn(member.email, password)).toBe(false);
  });

  it("管理者のメールアドレスでは、アカウントを作らず、管理者のアカウントも消さず、会員に登録できない知らせを記録する(FR-143、IF-085)", async () => {
    const staff = await createStaff(db);

    const notificationId = await applyForRegistration(deps(), {
      email: staff.email,
      password,
    });

    const { data: notification, error } = await db
      .from("sent_notifications")
      .select("kind, recipient_admin_id, recipient_member_id, sent_at")
      .eq("id", notificationId ?? "")
      .single();
    expect(error).toBeNull();
    expect(notification).toEqual({
      kind: "member_registration_refused",
      recipient_admin_id: staff.adminId,
      recipient_member_id: null,
      sent_at: null,
    });
    expect(await findTarget(staff.email)).toMatchObject({
      kind: "admin",
      auth_user_id: staff.authUserId,
      admin_id: staff.adminId,
    });
    expect(await findLinks(staff.authUserId)).toEqual([]);
  });

  it("外したスタッフのアカウントが消される前のメールアドレスでは、何もしない(AUTH-035、AUTH-038)", async () => {
    const removed = await createStaff(db, { removed: true });

    expect(
      await applyForRegistration(deps(), { email: removed.email, password }),
    ).toBeNull();

    expect(await findTarget(removed.email)).toMatchObject({
      kind: "withdrawing",
      auth_user_id: removed.authUserId,
    });
    expect(await findLinks(removed.authUserId)).toEqual([]);
  });

  it("退会した会員のメールアドレスでは、新しい申し込みとして扱う(FR-162)", async () => {
    const member = await createMember(db);
    const withdrawn = await db
      .from("members")
      .update({ withdrawn_at: new Date().toISOString() })
      .eq("id", member.memberId);
    expect(withdrawn.error).toBeNull();
    const deleted = await db.auth.admin.deleteUser(member.authUserId);
    expect(deleted.error).toBeNull();

    const notificationId = await applyForRegistration(deps(), {
      email: member.email,
      password,
    });

    expect(await findNotification(notificationId ?? "")).toMatchObject({
      kind: "registration_confirmation",
    });
    const target = await findTarget(member.email);
    expect(target.kind).toBe("pending");
    expect(target.auth_user_id).not.toBe(member.authUserId);
  });

  it("退会の途中(アカウントを消す前)の会員のメールアドレスでは、何もしない(AUTH-038)", async () => {
    const member = await createMember(db);
    const withdrawn = await db
      .from("members")
      .update({ withdrawn_at: new Date().toISOString() })
      .eq("id", member.memberId);
    expect(withdrawn.error).toBeNull();

    expect(
      await applyForRegistration(deps(), { email: member.email, password }),
    ).toBeNull();

    expect(await findTarget(member.email)).toMatchObject({
      kind: "withdrawing",
      auth_user_id: member.authUserId,
    });
    expect(await findLinks(member.authUserId)).toEqual([]);
  });

  it("同じメールアドレスの申し込みが同時に届いても、アカウントと使えるリンクは1つだけになる", async () => {
    const email = uniqueEmail();

    const results = await Promise.all([
      applyForRegistration(deps(), { email, password }),
      applyForRegistration(deps(), { email, password }),
      applyForRegistration(deps(), { email, password }),
    ]);

    // 大文字と小文字だけが違うアカウントが2つできていれば、ここでエラーになる。
    const target = await findTarget(email);
    expect(target.kind).toBe("pending");
    expect(await findLinks(target.auth_user_id ?? "")).toHaveLength(1);
    // 残ったアカウントの知らせを返した申し込みが、1つある。
    const remaining = await Promise.all(
      results.map((id) => (id ? findNotification(id) : null)),
    );
    expect(remaining.filter((notification) => notification)).toHaveLength(1);
  });

  it("大文字と小文字だけが違うメールアドレスは、同じメールアドレスとして扱い、アカウントを2つ作らない", async () => {
    const previous = await createAuthUser(db);

    await applyForRegistration(deps(), {
      email: previous.email.toUpperCase(),
      password,
    });

    // アカウントが2つできていれば、ここでエラーになる。
    const target = await findTarget(previous.email);
    expect(target.kind).toBe("pending");
    expect(target.auth_user_id).not.toBe(previous.authUserId);
  });
});

describe("confirmRegistration", () => {
  async function findMember(authUserId: string) {
    const { data, error } = await db
      .from("members")
      .select("terms_agreed_at")
      .eq("auth_user_id", authUserId);
    if (error) {
      throw error;
    }
    return data;
  }

  it("期限の中のリンクで、会員にし、同意した日時に、申し込んだ日時を入れる(FR-141、FR-212)", async () => {
    const createdAt = new Date(Date.now() - 10 * 60 * 1000);
    const application = await createApplication(db, { createdAt });
    const token = createLinkToken(testLinkTokenSecret, application.linkId);

    expect(await confirmRegistration({ db }, token)).toBe("confirmed");

    const members = await findMember(application.authUserId);
    expect(members).toHaveLength(1);
    expect(new Date(members[0].terms_agreed_at)).toEqual(createdAt);
    expect((await findTarget(application.email)).kind).toBe("member");
    const links = await findLinks(application.authUserId);
    expect(links[0].used_at).not.toBeNull();
  });

  it("同じリンクでもう一度押しても、会員は増えない", async () => {
    const application = await createApplication(db);
    const token = createLinkToken(testLinkTokenSecret, application.linkId);

    await confirmRegistration({ db }, token);
    expect(await confirmRegistration({ db }, token)).toBe("already_confirmed");

    expect(await findMember(application.authUserId)).toHaveLength(1);
  });

  it("期限を過ぎたリンクでは、会員にしない(FR-220)", async () => {
    const createdAt = new Date(Date.now() - 2 * hour);
    const application = await createApplication(db, {
      createdAt,
      expiresAt: new Date(createdAt.getTime() + hour),
    });
    const token = createLinkToken(testLinkTokenSecret, application.linkId);

    expect(await confirmRegistration({ db }, token)).toBe("expired");

    expect(await findMember(application.authUserId)).toEqual([]);
  });

  it("別の秘密の値で作ったリンクの値では、会員にしない", async () => {
    const application = await createApplication(db);
    const forged = createLinkToken(
      "another-link-token-secret-0123456789abcdef",
      application.linkId,
    );

    expect(await confirmRegistration({ db }, forged)).toBe("not_found");

    expect(await findMember(application.authUserId)).toEqual([]);
  });

  it.each(["", "abc", "a".repeat(44), `${"a".repeat(42)}+`])(
    "リンクの値の形でない値(%j)は、データベースを呼ばずに、not_found を返す",
    async (token) => {
      const unreachable = {
        get db(): never {
          throw new Error("データベースを呼んだ");
        },
      };
      expect(await confirmRegistration(unreachable, token)).toBe("not_found");
    },
  );
});
