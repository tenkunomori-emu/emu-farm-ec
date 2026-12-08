import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  listProducerSecondFactorRemovals,
  removeProducerSecondFactors,
} from "@/modules/account/admin-second-factor-removal";
import { createLinkToken } from "@/modules/account/link-token";
import {
  currentLoginStatus,
  logIn,
  type LoginDeps,
  type LoginEntrance,
  type LoginTokens,
} from "@/modules/account/login";
import { sessionIdOf } from "@/modules/account/login-cookie";
import { findSignedInAccount } from "@/modules/account/password-reconfirm";
import {
  finishEnrollment,
  type SecondFactorDeps,
  startEnrollment,
} from "@/modules/account/second-factor";
import { sendNotification } from "@/modules/notification/send";

import { createStaff, testLinkTokenSecret } from "../support/account-fixtures";
import {
  createTestNotificationDeps,
  fakeMailSender,
  findNotification,
} from "../support/notification";
import { createProducer } from "../support/producer-fixtures";
import {
  countAuthSessions,
  createTestSupabase,
  createTestUserClient,
  openTestDatabase,
  waitUntilLockWaiting,
} from "../support/supabase";
import { totpCode } from "../support/totp";

// 管理者が、生産者の2段階認証の手段の登録をすべて消す操作(FR-228、FR-234、FR-236、FR-245、FR-247、FR-254)を、
// 「会員とログイン」「知らせ」と、ローカルの Supabase の認証をつないで確かめる(基本設計書の TST-002)。作りは、Issue #321 にある。
// 認証アプリの代わりに、テストの道具(tests/support/totp.ts)でコードを作る。管理者は、スタッフで作る(TST-023)。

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

const deps: SecondFactorDeps = {
  createAuthClient: () => createTestSupabase(),
  db,
  createUserClient: createTestUserClient,
  linkTokenSecret: testLinkTokenSecret,
  now: () => new Date(),
};

const removalDeps = {
  db,
  createUserClient: createTestUserClient,
  getSignedInAccount: (accessToken: string) =>
    findSignedInAccount(deps, accessToken),
};

async function logInWithPassword(
  email: string,
  entrance: LoginEntrance,
): Promise<LoginTokens> {
  const result = await logIn(loginDeps, { email, password }, entrance);
  if (result.status !== "logged_in") {
    throw new Error(`ログインできなかった: ${result.status}`);
  }
  return result.tokens;
}

// パスワードのログインから、手段を登録するためのリンクで最初の手段を登録し、ログインを終えた画面のトークンを返す。
// 確認済みの手段がある人では、リンクが出ないため、失敗する(FR-248)。
async function signInWithFirstFactor(
  account: { email: string; authUserId: string },
  entrance: LoginEntrance,
): Promise<LoginTokens> {
  const tokens = await logInWithPassword(account.email, entrance);
  const { data: link, error } = await db
    .from("expiring_links")
    .select("id")
    .eq("purpose", "second_factor_enrollment")
    .eq("auth_user_id", account.authUserId)
    .is("used_at", null)
    .is("revoked_at", null)
    .single();
  if (error) {
    throw error;
  }
  const linkToken = createLinkToken(testLinkTokenSecret, link.id);
  const started = await startEnrollment(deps, tokens, linkToken);
  if (started.status !== "started") {
    throw new Error(`登録を始められなかった: ${started.status}`);
  }
  const finished = await finishEnrollment(
    deps,
    tokens,
    linkToken,
    started.factorId,
    totpCode(started.secret),
  );
  if (finished.status !== "verified") {
    throw new Error(`登録を終えられなかった: ${finished.status}`);
  }
  return finished.tokens;
}

async function verifiedFactorCount(authUserId: string): Promise<number> {
  const { data, error } = await db.rpc("account_verified_factor_count", {
    p_auth_user_id: authUserId,
  });
  if (error) {
    throw error;
  }
  return data;
}

async function countLoginSessions(authUserId: string): Promise<number> {
  const { count, error } = await db
    .from("login_sessions")
    .select("session_id", { count: "exact", head: true })
    .eq("auth_user_id", authUserId);
  if (error) {
    throw error;
  }
  return count ?? 0;
}

describe("管理者が、生産者の2段階認証の手段の登録をすべて消す", () => {
  it("スタッフが消すと、生産者の手段とログインの状態がすべて消え、消した記録と削除の知らせが1件ずつ残る。生産者は、次のログインで手段を登録し直せる(FR-228、FR-234、FR-236、FR-245、FR-247、FR-254)", async () => {
    const staff = await createStaff(db, { password });
    const producer = await createProducer(db, { password });
    const staffTokens = await signInWithFirstFactor(staff, "admin");
    const producerTokens = await signInWithFirstFactor(producer, "member");
    // 生産者の、ほかの画面のログインの途中(パスワードを確かめただけ)。
    await logInWithPassword(producer.email, "member");
    expect(await verifiedFactorCount(producer.authUserId)).toBe(1);
    expect(await countAuthSessions(producer.authUserId)).toBe(2);
    expect(await countLoginSessions(producer.authUserId)).toBe(2);

    const result = await removeProducerSecondFactors(
      removalDeps,
      staffTokens.accessToken,
      producer.producerId,
    );

    expect(result.status).toBe("removed");
    if (result.status !== "removed") {
      return;
    }
    expect(result.notificationIds).toHaveLength(1);
    // 手段と、ログインの状態(ログインの途中のものも)が、すべて消える(FR-234、FR-245)。
    expect(await verifiedFactorCount(producer.authUserId)).toBe(0);
    expect(await countAuthSessions(producer.authUserId)).toBe(0);
    expect(await countLoginSessions(producer.authUserId)).toBe(0);
    // 生産者がログインしていた画面は、次の求めで、ログインしていないものとして扱われる(FR-245、AUTH-030)。
    expect(
      await currentLoginStatus(loginDeps, producerTokens.accessToken),
    ).toBeNull();
    // 操作した管理者のログインの状態は、そのままである。
    expect(
      await currentLoginStatus(loginDeps, staffTokens.accessToken),
    ).toEqual({ status: "signed_in", accountKind: "admin" });

    // 本人に、すべて消したことを知らせるメールを、1通送る(FR-228)。
    const { mailSender, delivered } = fakeMailSender();
    const notificationDeps = createTestNotificationDeps(db, {
      mailSender,
      allowedRecipients: [producer.email],
    });
    expect(
      await sendNotification(notificationDeps, result.notificationIds[0]),
    ).toBe("sent");
    expect(delivered).toHaveLength(1);
    expect(delivered[0].mail.to).toBe(producer.email);
    expect(delivered[0].mail.subject).toContain("すべて削除されました");
    expect(
      (await findNotification(db, result.notificationIds[0])).sent_at,
    ).not.toBeNull();

    // 消した記録が、操作した管理者とともに残る(FR-254)。
    const removals = await listProducerSecondFactorRemovals(
      removalDeps,
      staffTokens.accessToken,
      producer.producerId,
    );
    expect(removals).toHaveLength(1);
    expect(removals[0].removedByEmail).toBe(staff.email);

    // もう一度消しても、消す手段がなく、記録は増えない。
    expect(
      await removeProducerSecondFactors(
        removalDeps,
        staffTokens.accessToken,
        producer.producerId,
      ),
    ).toEqual({ status: "no_factors" });
    expect(
      await listProducerSecondFactorRemovals(
        removalDeps,
        staffTokens.accessToken,
        producer.producerId,
      ),
    ).toHaveLength(1);

    // 生産者は、次のログインで、メールに届くリンクから、手段を登録し直して、ログインを終えられる(FR-236、FR-247)。
    const again = await signInWithFirstFactor(producer, "member");
    expect(await currentLoginStatus(loginDeps, again.accessToken)).toEqual({
      status: "signed_in",
      accountKind: "member",
    });
    expect(await verifiedFactorCount(producer.authUserId)).toBe(1);
  });

  it("生産者の本人と、ログインの途中の管理者は、消せない。役割が外れた生産者の手段は、消さない(FR-234)", async () => {
    const staff = await createStaff(db, { password });
    const producer = await createProducer(db, { password });
    const removed = await createProducer(db, { removed: true });
    const producerTokens = await signInWithFirstFactor(producer, "member");

    // 2段階目を終えた生産者は、自分の手段の登録を、この操作では消せない。
    expect(
      await removeProducerSecondFactors(
        removalDeps,
        producerTokens.accessToken,
        producer.producerId,
      ),
    ).toEqual({ status: "not_signed_in" });

    // パスワードを確かめただけの管理者(ログインの途中)は、消せない(AUTH-023)。
    const pendingStaffTokens = await logInWithPassword(staff.email, "admin");
    expect(
      await removeProducerSecondFactors(
        removalDeps,
        pendingStaffTokens.accessToken,
        producer.producerId,
      ),
    ).toEqual({ status: "not_signed_in" });
    // ログインの途中の管理者は、消した記録も読めない。
    expect(
      await listProducerSecondFactorRemovals(
        removalDeps,
        pendingStaffTokens.accessToken,
        producer.producerId,
      ),
    ).toEqual([]);
    expect(await verifiedFactorCount(producer.authUserId)).toBe(1);
    expect(await countAuthSessions(producer.authUserId)).toBe(1);

    // 役割が外れた生産者と、記録にない生産者の手段は、消さない。
    const staffTokens = await signInWithFirstFactor(staff, "admin");
    expect(
      await removeProducerSecondFactors(
        removalDeps,
        staffTokens.accessToken,
        removed.producerId,
      ),
    ).toEqual({ status: "not_producer" });
    expect(
      await removeProducerSecondFactors(
        removalDeps,
        staffTokens.accessToken,
        randomUUID(),
      ),
    ).toEqual({ status: "not_producer" });
  });

  it("Supabase の認証の2段階目の確認が進んでいる間に消しても、互いに待ち合って止まらず、確認が終わってから消す(TST-005)", async () => {
    // Supabase の認証の確認(supabase/auth v2.198.0 の verifyTOTPFactor)は、1つの書き込みの中で、challenge を書き換え、
    // そのあとで、手段(未確認の手段を確認済みにする、未確認の手段を消す)とログインの状態を書き換える。その書き込みを、同じ順の SQL で置き換え、途中で、消す関数を別の接続から呼ぶ。
    // 消す関数が、手段の行を challenge より先に押さえると、ここで互いに待ち合い、PostgreSQL が片方を取り消す。
    const staff = await createStaff(db, { password });
    const producer = await createProducer(db, { password });
    const staffTokens = await signInWithFirstFactor(staff, "admin");
    await signInWithFirstFactor(producer, "member");
    const verifying = openTestDatabase();
    const removing = openTestDatabase();
    const watching = openTestDatabase();

    try {
      // 生産者の確認済みの手段に、確認の途中の challenge を作る。未確認の手段も1つ置く。
      const [factor] = await watching<{ id: string }[]>`
        select id from auth.mfa_factors
        where user_id = ${producer.authUserId} and status = 'verified'
      `;
      const challengeId = randomUUID();
      await watching`
        insert into auth.mfa_challenges (id, factor_id, created_at, ip_address)
        values (${challengeId}, ${factor.id}, now(), '127.0.0.1')
      `;
      await watching`
        insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
        values (${randomUUID()}, ${producer.authUserId}, 'unverified', 'totp', 'unverified', now(), now())
      `;

      const a = await verifying.reserve();
      const b = await removing.reserve();
      await a`begin`;
      await a`update auth.mfa_challenges set verified_at = now() where id = ${challengeId}`;

      const [{ pid }] = await b<
        { pid: number }[]
      >`select pg_backend_pid() as pid`;
      const removal = b<{ status: string }[]>`
        select status from public.account_admin_remove_second_factors(
          ${sessionIdOf(staffTokens.accessToken)}, ${staff.authUserId}, ${producer.producerId}
        )
      `.execute();
      await waitUntilLockWaiting(watching, pid);

      // 確認の書き込みの残り。消す関数が手段の行を押さえていると、ここで待ち合う。
      await a`
        delete from auth.mfa_factors
        where user_id = ${producer.authUserId} and status = 'unverified' and factor_type = 'totp'
      `;
      await a`commit`;

      expect((await removal)[0].status).toBe("removed");
      expect(await verifiedFactorCount(producer.authUserId)).toBe(0);
      expect(await countAuthSessions(producer.authUserId)).toBe(0);
      a.release();
      b.release();
    } finally {
      await Promise.all([verifying.end(), removing.end(), watching.end()]);
    }
  });
});
