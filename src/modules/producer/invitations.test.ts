import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  createMember,
  createStaff,
  testLinkTokenSecret,
  uniqueEmail,
} from "../../../tests/support/account-fixtures";
import {
  createTestNotificationDeps,
  fakeMailSender,
  findNotification,
  testSiteUrl,
} from "../../../tests/support/notification";
import {
  createTestSupabase,
  createTestUserClient,
  insertLoginSession,
  openTestDatabase,
  waitUntilLockWaiting,
} from "../../../tests/support/supabase";
import type { SignedInAccount } from "../account";
import { issueExpiringLink } from "../account/expiring-link";
import { createLinkToken } from "../account/link-token";
import { sendNotification } from "../notification/send";

import {
  cancelInvitation,
  type InvitationDeps,
  PRODUCER_INVITATION_PATH,
  resendInvitation,
  sendInvitation,
} from "./invitations";

// 生産者の招待(FR-001、FR-004、FR-219、FR-231、IF-090)を、ローカルの Supabase に接続して確かめる(TST-004)。
// メール送信サービスを置き換え、受け取った中身と、送った知らせの記録で確かめる(TST-021)。
// どのテストも、そのテストが作った記録だけを使う(TST-023)。
// 管理者のログインの状態は、2段階目を終えた形で、データベースに直接作る(insertLoginSession)。
// この画面の人を返す処理(getSignedInAccount)は、アクセストークンを読むため、作ったログインの状態を返す形に置き換える。
// データベースの関数は、渡したログインの状態を、自分で確かめる(SYS-018)。

const db = createTestSupabase();

async function signedInStaff(): Promise<SignedInAccount> {
  const staff = await createStaff(db);
  const sessionId = await insertLoginSession(staff.authUserId, {
    createdAt: new Date(),
    secondFactorVerifiedAt: new Date(),
    aal: "aal2",
  });
  return {
    sessionId,
    authUserId: staff.authUserId,
    email: staff.email,
    emailKey: "\\x00",
    accountKind: "admin",
  };
}

function depsFor(account: SignedInAccount | null): InvitationDeps {
  return {
    db,
    createUserClient: createTestUserClient,
    getSignedInAccount: async () => account,
    issueExpiringLink: () =>
      issueExpiringLink({
        linkTokenSecret: testLinkTokenSecret,
        now: () => new Date(),
        newId: randomUUID,
      }),
    newId: randomUUID,
  };
}

async function linkIdOf(notificationId: string): Promise<string> {
  const { data, error } = await db
    .from("sent_notifications")
    .select("recipient_link_id")
    .eq("id", notificationId)
    .single();
  if (error) {
    throw error;
  }
  if (!data.recipient_link_id) {
    throw new Error(`知らせ ${notificationId} に、リンクの宛先がない`);
  }
  return data.recipient_link_id;
}

async function sendMail(notificationId: string, to: string) {
  const { mailSender, delivered } = fakeMailSender();
  const outcome = await sendNotification(
    createTestNotificationDeps(db, { mailSender, allowedRecipients: [to] }),
    notificationId,
  );
  return { outcome, delivered };
}

async function invitationOf(email: string) {
  const { data, error } = await db
    .from("producer_invitations")
    .select("id")
    .eq("email", email)
    .maybeSingle();
  if (error) {
    throw error;
  }
  return data;
}

describe("sendInvitation", () => {
  it("招待を送ると、招待されたメールアドレスに、招待を受ける画面のリンクを入れたメールが届く(FR-001、IF-090)", async () => {
    const admin = await signedInStaff();
    const email = uniqueEmail();

    const result = await sendInvitation(depsFor(admin), "access-token", email);
    if (result.status !== "sent") {
      throw new Error(`招待を送れなかった: ${result.status}`);
    }

    const { outcome, delivered } = await sendMail(result.notificationId, email);
    expect(outcome).toBe("sent");
    expect(delivered).toHaveLength(1);
    expect(delivered[0].mail.to).toBe(email);
    const token = createLinkToken(
      testLinkTokenSecret,
      await linkIdOf(result.notificationId),
    );
    expect(delivered[0].mail.text).toContain(
      `${testSiteUrl}${PRODUCER_INVITATION_PATH}?token=${token}`,
    );
    expect(await invitationOf(email)).not.toBeNull();
  });

  it("管理者のアカウントのメールアドレスには、招待を作らず、知らせも記録しない(FR-004)", async () => {
    const admin = await signedInStaff();
    const other = await createStaff(db);

    expect(
      await sendInvitation(depsFor(admin), "access-token", other.email),
    ).toEqual({ status: "admin_email" });
    expect(await invitationOf(other.email)).toBeNull();
  });

  it("送り直すと、前のメールは送らず(IF-106)、新しいリンクのメールだけを送る(FR-219、FR-249)", async () => {
    const admin = await signedInStaff();
    const email = uniqueEmail();
    const first = await sendInvitation(depsFor(admin), "access-token", email);
    const second = await sendInvitation(depsFor(admin), "access-token", email);
    if (first.status !== "sent" || second.status !== "sent") {
      throw new Error("招待を送れなかった");
    }

    expect((await sendMail(first.notificationId, email)).outcome).toBe(
      "no_longer_needed",
    );
    expect(
      (await findNotification(db, first.notificationId)).skipped_at,
    ).not.toBeNull();
    expect((await sendMail(second.notificationId, email)).outcome).toBe("sent");
  });

  it("会員のログインの状態と、ログインしていない画面からは、送らない", async () => {
    const member = await createMember(db);
    const memberAccount: SignedInAccount = {
      sessionId: randomUUID(),
      authUserId: member.authUserId,
      email: member.email,
      emailKey: "\\x00",
      accountKind: "member",
    };
    const email = uniqueEmail();

    expect(
      await sendInvitation(depsFor(memberAccount), "access-token", email),
    ).toEqual({ status: "not_signed_in" });
    expect(await sendInvitation(depsFor(null), "access-token", email)).toEqual({
      status: "not_signed_in",
    });
    expect(await invitationOf(email)).toBeNull();
  });

  it("2段階目を終えていない管理者のログインの状態では、データベースが断る(SYS-018)", async () => {
    const staff = await createStaff(db);
    const sessionId = await insertLoginSession(staff.authUserId, {
      createdAt: new Date(),
      aal: "aal1",
    });
    const pending: SignedInAccount = {
      sessionId,
      authUserId: staff.authUserId,
      email: staff.email,
      emailKey: "\\x00",
      accountKind: "admin",
    };
    const email = uniqueEmail();

    expect(
      await sendInvitation(depsFor(pending), "access-token", email),
    ).toEqual({ status: "not_signed_in" });
    expect(await invitationOf(email)).toBeNull();
  });
});

describe("resendInvitation", () => {
  it("一覧の行から送り直すと、同じ招待に新しいリンクを出し、前のメールは送らない(FR-219、FR-249、IF-106)", async () => {
    const admin = await signedInStaff();
    const email = uniqueEmail();
    const first = await sendInvitation(depsFor(admin), "access-token", email);
    const invitation = await invitationOf(email);
    if (first.status !== "sent" || !invitation) {
      throw new Error("招待を送れなかった");
    }

    const resent = await resendInvitation(
      depsFor(admin),
      "access-token",
      invitation.id,
    );
    if (resent.status !== "sent") {
      throw new Error(`送り直せなかった: ${resent.status}`);
    }
    expect((await invitationOf(email))?.id).toBe(invitation.id);
    expect((await sendMail(first.notificationId, email)).outcome).toBe(
      "no_longer_needed",
    );
    expect((await sendMail(resent.notificationId, email)).outcome).toBe("sent");
  });

  it("取り消した招待は、古い一覧の行から送り直しても、招待を作り直さず、メールも送らない(FR-231)", async () => {
    const admin = await signedInStaff();
    const email = uniqueEmail();
    await sendInvitation(depsFor(admin), "access-token", email);
    const invitation = await invitationOf(email);
    if (!invitation) {
      throw new Error("招待がない");
    }
    await cancelInvitation(depsFor(admin), "access-token", invitation.id);

    expect(
      await resendInvitation(depsFor(admin), "access-token", invitation.id),
    ).toEqual({ status: "not_open" });
    expect(await invitationOf(email)).toBeNull();
  });

  it("ログインを終えた管理者でなければ、送り直さない", async () => {
    expect(
      await resendInvitation(depsFor(null), "access-token", randomUUID()),
    ).toEqual({ status: "not_signed_in" });
  });
});

describe("cancelInvitation", () => {
  it("取り消すと、まだ送っていないメールは送らず(IF-106)、もう一度は取り消せない(FR-231)", async () => {
    const admin = await signedInStaff();
    const email = uniqueEmail();
    const sent = await sendInvitation(depsFor(admin), "access-token", email);
    if (sent.status !== "sent") {
      throw new Error(`招待を送れなかった: ${sent.status}`);
    }
    const invitation = await invitationOf(email);
    if (!invitation) {
      throw new Error("招待がない");
    }

    expect(
      await cancelInvitation(depsFor(admin), "access-token", invitation.id),
    ).toEqual({ status: "cancelled" });
    expect(await invitationOf(email)).toBeNull();
    expect((await sendMail(sent.notificationId, email)).outcome).toBe(
      "no_longer_needed",
    );
    expect(
      await cancelInvitation(depsFor(admin), "access-token", invitation.id),
    ).toEqual({ status: "not_open" });
  });

  it("形の違う招待の id は、データベースに渡さずに not_open を返す", async () => {
    const admin = await signedInStaff();
    expect(
      await cancelInvitation(depsFor(admin), "access-token", "not-a-uuid"),
    ).toEqual({ status: "not_open" });
  });

  it("ログインを終えた管理者でなければ、取り消さない", async () => {
    expect(
      await cancelInvitation(depsFor(null), "access-token", randomUUID()),
    ).toEqual({ status: "not_signed_in" });
  });
});

// 同じメールアドレスへの招待を、2つの接続で同時に送る(TST-005)。送る関数(producer_send_invitation)は、
// メールアドレスごとのロックで順に並べる。あとの書き込みは、先の書き込みの確定を待ってから、同じ招待に新しいリンクを出し、
// 招待は1つ、使えるリンクも1つになることを確かめる(FR-219、FR-249)。作りは、Issue #267 の「補足」にある。
describe("同じメールアドレスへの、同時の招待", () => {
  it("あとの書き込みは先の確定を待ち、招待は1つ、使えるリンクも1つになる", async () => {
    const admin = await signedInStaff();
    const email = uniqueEmail();
    const first = openTestDatabase();
    const second = openTestDatabase();
    const watching = openTestDatabase();

    function send(
      tx: Awaited<ReturnType<ReturnType<typeof openTestDatabase>["reserve"]>>,
    ) {
      const link = issueExpiringLink({
        linkTokenSecret: testLinkTokenSecret,
        now: () => new Date(),
        newId: randomUUID,
      });
      return tx<{ result: string }[]>`
        select public.producer_send_invitation(
          ${admin.sessionId}, ${admin.authUserId}, ${email}, ${link.linkId},
          ${link.tokenHash}::bytea, ${link.expiresAt}, ${randomUUID()}
        ) as result
      `;
    }

    try {
      const a = await first.reserve();
      const b = await second.reserve();
      await a`begin`;
      expect((await send(a))[0].result).toBe("sent");

      const [{ pid }] = await b<
        { pid: number }[]
      >`select pg_backend_pid() as pid`;
      const later = send(b).execute();
      await waitUntilLockWaiting(watching, pid);
      await a`commit`;

      expect((await later)[0].result).toBe("sent");
      const [counts] = await watching<
        { invitations: number; usable: number }[]
      >`
        select
          (select count(*)::integer from public.producer_invitations where email = ${email}) as invitations,
          (select count(*)::integer from public.expiring_links l
             join public.producer_invitations i on i.id = l.producer_invitation_id
             where i.email = ${email} and l.used_at is null and l.revoked_at is null) as usable
      `;
      expect(counts).toEqual({ invitations: 1, usable: 1 });
      a.release();
      b.release();
    } finally {
      await Promise.all([first.end(), second.end(), watching.end()]);
    }
  });
});
