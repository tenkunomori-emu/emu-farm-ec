import { AuthApiError } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type Application,
  createApplication,
  createAuthUser,
  createMember,
  createStaff,
  testLinkTokenSecret,
} from "../../../tests/support/account-fixtures";
import {
  backdateAuthUser,
  countAuthSessions,
  createTestSupabase,
  insertLoginSession,
  resetDatabase,
} from "../../../tests/support/supabase";

import {
  deleteExpiredApplications,
  deleteExpiredPendingLogins,
  deleteFinishedLinks,
  deleteWithdrawnAccounts,
} from "./cleanup";
import { createLinkToken } from "./link-token";
import { confirmRegistration } from "./registration";

// 1時間ごとの定期実行の処理(OPS-039)を、ローカルの Supabase に接続して確かめる(TST-004)。
// すべての記録を扱うため、ほかのテストと同時に動かさず(TST-023)、テストごとに記録を消してから始める。
// 期限は、記録した日時を過去にして確かめる(TST-025)。

const db = createTestSupabase();
const hour = 60 * 60 * 1000;
const deps = { db, now: () => new Date() };

// 作ってから ageMs がたった申し込みを作る。
async function createAgedApplication(ageMs: number): Promise<Application> {
  const createdAt = new Date(Date.now() - ageMs);
  const application = await createApplication(db, { createdAt });
  await backdateAuthUser(application.authUserId, createdAt);
  return application;
}

async function authUserExists(authUserId: string): Promise<boolean> {
  const { error } = await db.auth.admin.getUserById(authUserId);
  if (error && error.status !== 404) {
    throw error;
  }
  return error === null;
}

async function count(
  table: "expiring_links" | "sent_notifications",
  id: string,
): Promise<number> {
  const { count: rows, error } = await db
    .from(table)
    .select("id", { count: "exact", head: true })
    .eq("id", id);
  if (error) {
    throw error;
  }
  return rows ?? 0;
}

async function findKind(email: string): Promise<string | null> {
  const { data, error } = await db.rpc("account_find_registration_target", {
    p_email: email,
  });
  if (error) {
    throw error;
  }
  return data.kind;
}

beforeEach(async () => {
  await resetDatabase();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("deleteExpiredApplications", () => {
  it("作ってから1時間を過ぎた、確認されなかった申し込みを、リンクと知らせごと消す(AUTH-019)", async () => {
    const expired = await createAgedApplication(hour + 60 * 1000);
    const waiting = await createAgedApplication(hour - 60 * 1000);

    expect(await deleteExpiredApplications(deps)).toEqual({
      deleted: 1,
      failed: 0,
    });

    expect(await authUserExists(expired.authUserId)).toBe(false);
    expect(await count("expiring_links", expired.linkId)).toBe(0);
    expect(await count("sent_notifications", expired.notificationId)).toBe(0);
    // 同じメールアドレスで、申し込み直せる。
    expect(await findKind(expired.email)).toBe("new");
    // 期限の中の申し込みは、残る。
    expect(await authUserExists(waiting.authUserId)).toBe(true);
    expect(await count("expiring_links", waiting.linkId)).toBe(1);
  });

  it("リンクのないアカウントも、作ってから1時間を過ぎたら消す", async () => {
    const { authUserId } = await createAuthUser(db);
    await backdateAuthUser(authUserId, new Date(Date.now() - 2 * hour));

    expect(await deleteExpiredApplications(deps)).toEqual({
      deleted: 1,
      failed: 0,
    });
    expect(await authUserExists(authUserId)).toBe(false);
  });

  it("会員のアカウントは、作ってから1時間を過ぎていても、消さない", async () => {
    const member = await createMember(db);
    await backdateAuthUser(member.authUserId, new Date(Date.now() - 2 * hour));

    expect(await deleteExpiredApplications(deps)).toEqual({
      deleted: 0,
      failed: 0,
    });
    expect(await authUserExists(member.authUserId)).toBe(true);
  });

  it("管理者のアカウントは、外したスタッフのものも含め、作ってから1時間を過ぎていても、消さない(AUTH-019)", async () => {
    const staff = await createStaff(db);
    const removed = await createStaff(db, { removed: true });
    await backdateAuthUser(staff.authUserId, new Date(Date.now() - 2 * hour));
    await backdateAuthUser(removed.authUserId, new Date(Date.now() - 2 * hour));

    expect(await deleteExpiredApplications(deps)).toEqual({
      deleted: 0,
      failed: 0,
    });
    expect(await authUserExists(staff.authUserId)).toBe(true);
    expect(await authUserExists(removed.authUserId)).toBe(true);
  });

  it("1回に扱う件数は、上限までにし、残りは、次の回に消す(OPS-031、TST-030)", async () => {
    const first = await createAgedApplication(4 * hour);
    const second = await createAgedApplication(3 * hour);
    const third = await createAgedApplication(2 * hour);

    expect(await deleteExpiredApplications(deps, 2)).toEqual({
      deleted: 2,
      failed: 0,
    });
    expect(await authUserExists(first.authUserId)).toBe(false);
    expect(await authUserExists(second.authUserId)).toBe(false);
    expect(await authUserExists(third.authUserId)).toBe(true);

    expect(await deleteExpiredApplications(deps, 2)).toEqual({
      deleted: 1,
      failed: 0,
    });
    expect(await authUserExists(third.authUserId)).toBe(false);
  });

  it("同じ回が同時に2度動いても、失敗にならず、申し込みは消える(TST-029)", async () => {
    const expired = await createAgedApplication(2 * hour);

    const results = await Promise.all([
      deleteExpiredApplications(deps),
      deleteExpiredApplications(deps),
    ]);

    expect(results.map((result) => result.failed)).toEqual([0, 0]);
    expect(await authUserExists(expired.authUserId)).toBe(false);
    expect(await deleteExpiredApplications(deps)).toEqual({
      deleted: 0,
      failed: 0,
    });
  });

  it("選んだあとに会員になったアカウントは、消えない", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const member = await createMember(db);

    // 選ぶ処理が、会員になる前のアカウントを返した場合を、作る。
    const staleDeps = {
      ...deps,
      db: new Proxy(db, {
        get(target, property, receiver) {
          if (property === "rpc") {
            return async () => ({ data: [member.authUserId], error: null });
          }
          return Reflect.get(target, property, receiver);
        },
      }),
    };

    expect(await deleteExpiredApplications(staleDeps)).toEqual({
      deleted: 0,
      failed: 1,
    });
    expect(await authUserExists(member.authUserId)).toBe(true);
    expect(await findKind(member.email)).toBe("member");
  });
});

describe("deleteWithdrawnAccounts", () => {
  // 退会の書き込みのあと、アカウントを消せなかった会員を作る(退会した日時だけを入れる)。
  async function createWithdrawingMember() {
    const member = await createMember(db);
    const { error } = await db
      .from("members")
      .update({ withdrawn_at: new Date().toISOString() })
      .eq("id", member.memberId);
    if (error) {
      throw error;
    }
    return member;
  }

  async function findAuthUserId(memberId: string): Promise<string | null> {
    const { data, error } = await db
      .from("members")
      .select("auth_user_id")
      .eq("id", memberId)
      .single();
    if (error) {
      throw error;
    }
    return data.auth_user_id;
  }

  it("退会したのに残っているアカウントを消し、会員の行は残す。退会していない会員のアカウントは消さない(AUTH-034、AUTH-038)", async () => {
    const withdrawing = await createWithdrawingMember();
    const member = await createMember(db);
    expect(await findKind(withdrawing.email)).toBe("withdrawing");

    expect(await deleteWithdrawnAccounts(deps)).toEqual({
      deleted: 1,
      failed: 0,
    });

    expect(await authUserExists(withdrawing.authUserId)).toBe(false);
    expect(await findAuthUserId(withdrawing.memberId)).toBeNull();
    // アカウントが消えたあとは、同じメールアドレスで、新しく申し込める(FR-162)。
    expect(await findKind(withdrawing.email)).toBe("new");
    expect(await authUserExists(member.authUserId)).toBe(true);
    // 消したアカウントは、次の回には選ばれない。
    expect(await deleteWithdrawnAccounts(deps)).toEqual({
      deleted: 0,
      failed: 0,
    });
  });

  it("1件が消せなくても、残りは消し、消せなかった数を返す", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const first = await createWithdrawingMember();
    const second = await createWithdrawingMember();
    const deleteUser = db.auth.admin.deleteUser.bind(db.auth.admin);
    vi.spyOn(db.auth.admin, "deleteUser").mockImplementation(async (id) =>
      id === first.authUserId
        ? {
            data: { user: null },
            error: new AuthApiError("消せない", 500, "unexpected_failure"),
          }
        : deleteUser(id),
    );

    expect(await deleteWithdrawnAccounts(deps)).toEqual({
      deleted: 1,
      failed: 1,
    });
    expect(await authUserExists(first.authUserId)).toBe(true);
    expect(await authUserExists(second.authUserId)).toBe(false);
  });

  it("1回に扱う件数は、上限までにし、残りは、次の回に消す(OPS-031、TST-030)", async () => {
    for (let i = 0; i < 3; i += 1) {
      await createWithdrawingMember();
    }

    expect(await deleteWithdrawnAccounts(deps, 2)).toEqual({
      deleted: 2,
      failed: 0,
    });
    expect(await deleteWithdrawnAccounts(deps, 2)).toEqual({
      deleted: 1,
      failed: 0,
    });
    expect(await deleteWithdrawnAccounts(deps, 2)).toEqual({
      deleted: 0,
      failed: 0,
    });
  });
});

describe("deleteExpiredPendingLogins", () => {
  async function loginSessionExists(sessionId: string): Promise<boolean> {
    const { count: rows, error } = await db
      .from("login_sessions")
      .select("session_id", { count: "exact", head: true })
      .eq("session_id", sessionId);
    if (error) {
      throw error;
    }
    return (rows ?? 0) > 0;
  }

  it("1時間を過ぎた、管理者のログインの途中を、Supabase の認証のログインの状態と一緒に消す(AUTH-023、AUTH-031)", async () => {
    const staff = await createStaff(db);
    const member = await createMember(db);
    const past = new Date(Date.now() - hour - 60 * 1000);
    const expired = await insertLoginSession(staff.authUserId, {
      createdAt: past,
    });
    const waiting = await insertLoginSession(staff.authUserId, {
      createdAt: new Date(),
    });
    const verified = await insertLoginSession(staff.authUserId, {
      createdAt: past,
      secondFactorVerifiedAt: past,
    });
    const memberSession = await insertLoginSession(member.authUserId, {
      createdAt: past,
    });

    expect(await deleteExpiredPendingLogins(deps)).toBe(1);

    expect(await loginSessionExists(expired)).toBe(false);
    expect(await countAuthSessions(staff.authUserId)).toBe(2);
    // 1時間たっていないログインの途中と、2段階目を終えたログインの状態は、残る。
    expect(await loginSessionExists(waiting)).toBe(true);
    expect(await loginSessionExists(verified)).toBe(true);
    // 2段階認証が要らない会員のログインの状態は、2段階目の日時が空でも、消さない。
    expect(await loginSessionExists(memberSession)).toBe(true);
    expect(await countAuthSessions(member.authUserId)).toBe(1);
  });

  it("1回に扱う件数は、上限までにし、残りは、次の回に消す(OPS-031、TST-030)", async () => {
    const staff = await createStaff(db);
    for (const age of [4, 3, 2]) {
      await insertLoginSession(staff.authUserId, {
        createdAt: new Date(Date.now() - age * hour),
      });
    }

    expect(await deleteExpiredPendingLogins(deps, 2)).toBe(2);
    expect(await deleteExpiredPendingLogins(deps, 2)).toBe(1);
    expect(await deleteExpiredPendingLogins(deps, 2)).toBe(0);
  });
});

describe("deleteFinishedLinks", () => {
  it("使われたリンクと、期限を過ぎたリンクを、知らせごと消し、使えるリンクは残す(AUTH-018)", async () => {
    const confirmed = await createApplication(db);
    expect(
      await confirmRegistration(
        { db },
        createLinkToken(testLinkTokenSecret, confirmed.linkId),
      ),
    ).toBe("confirmed");
    const createdAt = new Date(Date.now() - 2 * hour);
    const expired = await createApplication(db, {
      createdAt,
      expiresAt: new Date(createdAt.getTime() + hour),
    });
    const usable = await createApplication(db);

    expect(await deleteFinishedLinks(deps)).toBe(2);

    expect(await count("expiring_links", confirmed.linkId)).toBe(0);
    expect(await count("sent_notifications", confirmed.notificationId)).toBe(0);
    expect(await count("expiring_links", expired.linkId)).toBe(0);
    expect(await count("expiring_links", usable.linkId)).toBe(1);
    expect(await count("sent_notifications", usable.notificationId)).toBe(1);
    // 会員は、残る。
    expect(await findKind(confirmed.email)).toBe("member");
  });

  it("2段階認証の手段の登録のリンクも、使われたもの、使えなくしたもの、期限を過ぎたものを、知らせ(IF-088)ごと消し、使えるリンクは残す(AUTH-018)", async () => {
    const now = Date.now();
    const cases = {
      used: { usedAt: new Date(now).toISOString() },
      revoked: { revokedAt: new Date(now).toISOString() },
      expired: {
        createdAt: new Date(now - 2 * hour).toISOString(),
        expiresAt: new Date(now - hour).toISOString(),
      },
      usable: {},
    } as const;
    const links: Record<string, { linkId: string; notificationId: string }> =
      {};
    for (const [name, options] of Object.entries(cases)) {
      // 使える状態のリンクは、同じアカウントで1つだけのため、リンクごとに管理者を作る。
      const staff = await createStaff(db);
      const linkId = crypto.randomUUID();
      const notificationId = crypto.randomUUID();
      const link = await db.from("expiring_links").insert({
        id: linkId,
        purpose: "second_factor_enrollment",
        auth_user_id: staff.authUserId,
        token_hash: `\\x${linkId.replace(/-/g, "")}`,
        created_at: "createdAt" in options ? options.createdAt : undefined,
        expires_at:
          "expiresAt" in options
            ? options.expiresAt
            : new Date(now + hour).toISOString(),
        used_at: "usedAt" in options ? options.usedAt : null,
        revoked_at: "revokedAt" in options ? options.revokedAt : null,
      });
      if (link.error) {
        throw link.error;
      }
      const notification = await db.from("sent_notifications").insert({
        id: notificationId,
        kind: "second_factor_enrollment",
        recipient_link_id: linkId,
      });
      if (notification.error) {
        throw notification.error;
      }
      links[name] = { linkId, notificationId };
    }

    expect(await deleteFinishedLinks(deps)).toBe(3);

    for (const name of ["used", "revoked", "expired"]) {
      expect(await count("expiring_links", links[name].linkId)).toBe(0);
      expect(
        await count("sent_notifications", links[name].notificationId),
      ).toBe(0);
    }
    expect(await count("expiring_links", links.usable.linkId)).toBe(1);
    expect(await count("sent_notifications", links.usable.notificationId)).toBe(
      1,
    );
  });

  it("1回に扱う件数は、上限までにし、残りは、次の回に消す(OPS-031、TST-030)", async () => {
    for (const age of [4, 3, 2]) {
      const createdAt = new Date(Date.now() - age * hour);
      await createApplication(db, {
        createdAt,
        expiresAt: new Date(createdAt.getTime() + hour),
      });
    }

    expect(await deleteFinishedLinks(deps, 2)).toBe(2);
    expect(await deleteFinishedLinks(deps, 2)).toBe(1);
    expect(await deleteFinishedLinks(deps, 2)).toBe(0);
  });
});
