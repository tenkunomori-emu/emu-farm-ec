import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  createAuthUser,
  createMember,
  createStaff,
  testLinkTokenSecret,
  uniqueEmail,
} from "../../../tests/support/account-fixtures";
import {
  createTestNotificationDeps,
  fakeMailSender,
  testSiteUrl,
} from "../../../tests/support/notification";
import {
  countAuthSessions,
  createTestSupabase,
  createTestUserClient,
  insertLoginSession,
  openTestDatabase,
  waitUntilLockWaiting,
} from "../../../tests/support/supabase";
import type { SignedInAccount } from "../account";
import {
  expiringLinkTokenHash,
  issueExpiringLink,
} from "../account/expiring-link";
import {
  createInvitedAccount,
  deleteInvitedAccount,
} from "../account/invited-account";
import { createLinkToken } from "../account/link-token";
import { sendNotification } from "../notification/send";

import {
  acceptInvitation,
  checkInvitationLink,
  type ConsentDeps,
  producerIdOfInvitationToken,
  reissueInvitationLink,
} from "./consent";
import {
  cancelInvitation,
  type InvitationDeps,
  PRODUCER_INVITATION_PATH,
  sendInvitation,
} from "./invitations";

// 招待への同意と、生産者の役割(TRN-034、FR-002、FR-003、FR-212、FR-229、FR-233、FR-253、FR-255)を、
// ローカルの Supabase に接続して確かめる(TST-004)。作りの決定は、Issue #269 の「補足」にある。
// どのテストも、そのテストが作った記録だけを使う(TST-023)。招待は、ログインを終えたスタッフが送った形で作る。

const db = createTestSupabase();

function issue() {
  return issueExpiringLink({
    linkTokenSecret: testLinkTokenSecret,
    now: () => new Date(),
    newId: randomUUID,
  });
}

const deps: ConsentDeps = {
  db,
  expiringLinkTokenHash,
  createInvitedAccount: (email, password) =>
    createInvitedAccount({ db }, email, password),
  deleteInvitedAccount: (authUserId) =>
    deleteInvitedAccount({ db }, authUserId),
  issueExpiringLink: issue,
  newId: randomUUID,
};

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

function invitationDeps(admin: SignedInAccount): InvitationDeps {
  return {
    db,
    createUserClient: createTestUserClient,
    getSignedInAccount: async () => admin,
    issueExpiringLink: issue,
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

// 招待を送り、招待のメールのリンクの値(?token=)を返す。
async function invite(
  email: string,
): Promise<{ admin: SignedInAccount; token: string; linkId: string }> {
  const admin = await signedInStaff();
  const result = await sendInvitation(
    invitationDeps(admin),
    "access-token",
    email,
  );
  if (result.status !== "sent") {
    throw new Error(`招待を送れなかった: ${result.status}`);
  }
  const linkId = await linkIdOf(result.notificationId);
  return {
    admin,
    linkId,
    token: createLinkToken(testLinkTokenSecret, linkId),
  };
}

async function producerOf(memberId: string) {
  const { data, error } = await db
    .from("producers")
    .select("application_fee_percent, stripe_account_id, removed_at")
    .eq("member_id", memberId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  return data;
}

async function producerIdOf(memberId: string): Promise<string | null> {
  const { data, error } = await db
    .from("producers")
    .select("id")
    .eq("member_id", memberId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  return data?.id ?? null;
}

async function registrationKind(email: string): Promise<string | null> {
  const { data, error } = await db.rpc("account_find_registration_target", {
    p_email: email,
  });
  if (error) {
    throw error;
  }
  return data.kind;
}

describe("会員のアカウントがある人の同意", () => {
  it("同意すると生産者の役割が付き、率は15%で、その会員のログインの状態をすべて終わらせる(FR-002、FR-253)", async () => {
    const member = await createMember(db);
    await insertLoginSession(member.authUserId, { createdAt: new Date() });
    const { token } = await invite(member.email);

    expect(await checkInvitationLink(deps, token)).toEqual({
      status: "usable",
      email: member.email,
      hasMember: true,
    });
    expect(await producerOf(member.memberId)).toBeNull();

    const result = await acceptInvitation(deps, token, {
      agreedToProducerTerms: true,
    });
    // 入口が Stripe のアカウントを作るために、役割を付けた生産者の id を返す(IF-009)。
    const producerId = await producerIdOf(member.memberId);
    expect(producerId).not.toBeNull();
    expect(result).toEqual({ status: "accepted", producerId });
    expect(await producerOf(member.memberId)).toEqual({
      application_fee_percent: 15,
      stripe_account_id: null,
      removed_at: null,
    });
    expect(await countAuthSessions(member.authUserId)).toBe(0);
    expect(await checkInvitationLink(deps, token)).toEqual({ status: "used" });
  });

  it("生産者向けの利用規約に同意しないと、役割は付かない(FR-002)", async () => {
    const member = await createMember(db);
    const { token } = await invite(member.email);

    expect(
      await acceptInvitation(deps, token, { agreedToProducerTerms: false }),
    ).toEqual({ status: "terms_not_agreed" });
    expect(await producerOf(member.memberId)).toBeNull();
  });
});

describe("会員のアカウントがない人の同意", () => {
  it("パスワードを決めて同意すると、会員のアカウントが作られ、生産者の役割が付く(FR-003、FR-212、FR-255)", async () => {
    const email = uniqueEmail();
    const { token } = await invite(email);
    expect(await checkInvitationLink(deps, token)).toEqual({
      status: "usable",
      email,
      hasMember: false,
    });

    expect(
      await acceptInvitation(deps, token, {
        agreedToProducerTerms: true,
        newMember: { password: "password-12345", agreedToBuyerTerms: true },
      }),
    ).toEqual({ status: "accepted", producerId: expect.any(String) });
    expect(await registrationKind(email)).toBe("member");
  });

  it("他人が申し込んだ確認を待っているアカウントは消し、本人が決めたパスワードの新しいアカウントで会員にする(AUTH-019)", async () => {
    const email = uniqueEmail();
    const pending = await createAuthUser(db, email, "someone-else-password");
    const { token } = await invite(email);

    expect(
      await acceptInvitation(deps, token, {
        agreedToProducerTerms: true,
        newMember: { password: "password-12345", agreedToBuyerTerms: true },
      }),
    ).toEqual({ status: "accepted", producerId: expect.any(String) });
    const { error } = await db.auth.admin.getUserById(pending.authUserId);
    expect(error).not.toBeNull();
    const { data, error: memberError } = await db.rpc(
      "account_find_registration_target",
      { p_email: email },
    );
    if (memberError) {
      throw memberError;
    }
    expect(data.kind).toBe("member");
    expect(data.auth_user_id).not.toBe(pending.authUserId);
  });

  it("購入者向けの利用規約とプライバシーポリシーに同意しないと、アカウントを作らない(FR-212)", async () => {
    const email = uniqueEmail();
    const { token } = await invite(email);

    expect(
      await acceptInvitation(deps, token, {
        agreedToProducerTerms: true,
        newMember: { password: "password-12345", agreedToBuyerTerms: false },
      }),
    ).toEqual({ status: "terms_not_agreed" });
    expect(await registrationKind(email)).toBe("new");
  });

  it("取り消す前に開いた画面から同意しても、役割は付かず、アカウントも残らない(FR-233)", async () => {
    const email = uniqueEmail();
    const { admin, token } = await invite(email);
    expect((await checkInvitationLink(deps, token)).status).toBe("usable");
    const { data: invitation, error } = await db
      .from("producer_invitations")
      .select("id")
      .eq("email", email)
      .single();
    if (error) {
      throw error;
    }
    expect(
      await cancelInvitation(
        invitationDeps(admin),
        "access-token",
        invitation.id,
      ),
    ).toEqual({ status: "cancelled" });

    expect(
      await acceptInvitation(deps, token, {
        agreedToProducerTerms: true,
        newMember: { password: "password-12345", agreedToBuyerTerms: true },
      }),
    ).toEqual({ status: "cancelled" });
    expect(await registrationKind(email)).toBe("new");
  });

  it("画面を開いたあとに会員になったメールアドレスでは、アカウントを作らず、画面を開き直してもらう", async () => {
    const email = uniqueEmail();
    const { token } = await invite(email);
    expect((await checkInvitationLink(deps, token)).status).toBe("usable");
    const member = await createMember(db, { email });

    expect(
      await acceptInvitation(deps, token, {
        agreedToProducerTerms: true,
        newMember: { password: "password-12345", agreedToBuyerTerms: true },
      }),
    ).toEqual({ status: "path_changed" });
    expect(await producerOf(member.memberId)).toBeNull();
  });
});

describe("期限の過ぎたリンクから新しいリンクを送らせる(FR-229)", () => {
  it("招待されたメールアドレスにだけ新しいリンクが届き、使えるリンクがある間は、古いリンクから送らない", async () => {
    const email = uniqueEmail();
    const { linkId, token } = await invite(email);
    const past = Date.now() - 2 * 60 * 60 * 1000;
    const { error } = await db
      .from("expiring_links")
      .update({
        created_at: new Date(past).toISOString(),
        expires_at: new Date(past + 60 * 60 * 1000).toISOString(),
      })
      .eq("id", linkId);
    if (error) {
      throw error;
    }
    expect(await checkInvitationLink(deps, token)).toEqual({
      status: "expired",
    });
    expect(
      await acceptInvitation(deps, token, { agreedToProducerTerms: true }),
    ).toEqual({ status: "expired" });

    const result = await reissueInvitationLink(deps, token);
    if (result.status !== "sent") {
      throw new Error(`新しいリンクを送れなかった: ${result.status}`);
    }
    const { mailSender, delivered } = fakeMailSender();
    expect(
      await sendNotification(
        createTestNotificationDeps(db, {
          mailSender,
          allowedRecipients: [email],
        }),
        result.notificationId,
      ),
    ).toBe("sent");
    expect(delivered).toHaveLength(1);
    expect(delivered[0].mail.to).toBe(email);
    const newToken = createLinkToken(
      testLinkTokenSecret,
      await linkIdOf(result.notificationId),
    );
    expect(delivered[0].mail.text).toContain(
      `${testSiteUrl}${PRODUCER_INVITATION_PATH}?token=${newToken}`,
    );

    expect(await reissueInvitationLink(deps, token)).toEqual({
      status: "superseded",
    });
    expect(await reissueInvitationLink(deps, newToken)).toEqual({
      status: "usable",
    });
    expect((await checkInvitationLink(deps, newToken)).status).toBe("usable");
  });

  it("形の違うリンクの値は、データベースを呼ばずに not_found", async () => {
    expect(await checkInvitationLink(deps, "short")).toEqual({
      status: "not_found",
    });
    expect(await reissueInvitationLink(deps, "short")).toEqual({
      status: "not_found",
    });
  });
});

// 同じ招待への同意を、2つの接続で同時に送る(TST-005)。同意の関数(producer_accept_invitation)は、招待の行を排他で押さえる。
// あとの書き込みは、先の書き込みの確定を待ってから、招待が受けられたことを読み、役割は1つだけ付くことを確かめる。
describe("同じ招待への、同時の同意", () => {
  it("あとの書き込みは先の確定を待って used を返し、生産者の行は1つだけになる", async () => {
    const member = await createMember(db);
    const { token } = await invite(member.email);
    const tokenHash = expiringLinkTokenHash(token);
    const first = openTestDatabase();
    const second = openTestDatabase();
    const watching = openTestDatabase();

    function accept(
      tx: Awaited<ReturnType<ReturnType<typeof openTestDatabase>["reserve"]>>,
    ) {
      return tx<{ result: string }[]>`
        select public.producer_accept_invitation(${tokenHash}::bytea) as result
      `;
    }

    try {
      const a = await first.reserve();
      const b = await second.reserve();
      await a`begin`;
      expect((await accept(a))[0].result).toBe("accepted");

      const [{ pid }] = await b<
        { pid: number }[]
      >`select pg_backend_pid() as pid`;
      const later = accept(b).execute();
      await waitUntilLockWaiting(watching, pid);
      await a`commit`;

      expect((await later)[0].result).toBe("used");
      const [{ count }] = await watching<{ count: number }[]>`
        select count(*)::integer as count from public.producers where member_id = ${member.memberId}
      `;
      expect(count).toBe(1);
      a.release();
      b.release();
    } finally {
      await Promise.all([first.end(), second.end(), watching.end()]);
    }
  });
});

describe("producerIdOfInvitationToken", () => {
  it("リンクがないときは、null を返す", async () => {
    expect(await producerIdOfInvitationToken(db, "\\xff")).toBeNull();
  });
});
