import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { createLinkToken } from "@/modules/account/link-token";
import {
  currentLoginStatus,
  logIn,
  type LoginDeps,
  type LoginTokens,
} from "@/modules/account/login";
import { sessionIdOf } from "@/modules/account/login-cookie";
import { loginThrottleKey, toByteaHex } from "@/modules/account/login-throttle";
import {
  finishEnrollment,
  type SecondFactorDeps,
  startEnrollment,
  verifySecondFactor,
} from "@/modules/account/second-factor";
import { sendNotification } from "@/modules/notification/send";

import { createStaff, testLinkTokenSecret } from "../support/account-fixtures";
import {
  createTestNotificationDeps,
  fakeMailSender,
} from "../support/notification";
import {
  countAuthSessions,
  createTestSupabase,
  createTestUserClient,
} from "../support/supabase";
import { totpCode, wrongTotpCode } from "../support/totp";

// 2段階認証(FR-147、FR-236、FR-247〜FR-249、FR-228)を、「会員とログイン」「知らせ」と、ローカルの Supabase の認証を
// つないで確かめる(基本設計書の TST-002)。認証アプリの代わりに、テストの道具(tests/support/totp.ts)でコードを作る。
// 管理者は、スタッフで作る(TST-023)。2段階認証が要る会員(生産者の役割)は、まだない(生産者の登録の Issue で確かめる)。
// Supabase の認証のログインの回数の制限(supabase/config.toml の sign_in_sign_ups)を超えないよう、ログインは5回にとどめる。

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

const secondFactorDeps: SecondFactorDeps = {
  createAuthClient: () => createTestSupabase(),
  db,
  createUserClient: createTestUserClient,
  linkTokenSecret: testLinkTokenSecret,
  now: () => new Date(),
};

async function logInAsAdmin(
  email: string,
  options: { fromEnrollmentLink?: boolean } = {},
) {
  const result = await logIn(
    loginDeps,
    { email, password, fromEnrollmentLink: options.fromEnrollmentLink },
    "admin",
  );
  if (result.status !== "logged_in") {
    throw new Error(`ログインできなかった: ${result.status}`);
  }
  return result;
}

// その人の、使える手段の登録のリンク。リンクの値は、記録の id から作り直す(link-token.ts)。
async function findUsableEnrollmentLinks(authUserId: string) {
  const { data, error } = await db
    .from("expiring_links")
    .select("id")
    .eq("purpose", "second_factor_enrollment")
    .eq("auth_user_id", authUserId)
    .is("used_at", null)
    .is("revoked_at", null);
  if (error) {
    throw error;
  }
  return data.map((link) => ({
    id: link.id,
    token: createLinkToken(testLinkTokenSecret, link.id),
  }));
}

async function findLoginSessionIds(authUserId: string): Promise<string[]> {
  const { data, error } = await db
    .from("login_sessions")
    .select("session_id")
    .eq("auth_user_id", authUserId);
  if (error) {
    throw error;
  }
  return data.map((row) => row.session_id).sort();
}

async function listFactors(tokens: LoginTokens) {
  const auth = createTestSupabase();
  const { error } = await auth.auth.setSession({
    access_token: tokens.accessToken,
    refresh_token: tokens.refreshToken,
  });
  if (error) {
    throw error;
  }
  const { data, error: listError } = await auth.auth.mfa.listFactors();
  if (listError) {
    throw listError;
  }
  return { auth, factors: data.all };
}

describe("2段階認証の最初の登録と、コードの確認", () => {
  it("手段のない管理者は、リンクを開いた画面で手段を登録してログインを終え、次はコードでログインできる(FR-147、FR-236、FR-247〜FR-249、FR-228)", async () => {
    const staff = await createStaff(db, { password });

    // パスワードを確かめると、ログインの途中になり、手段を登録するためのリンクを送る(FR-248)。
    const first = await logInAsAdmin(staff.email);
    expect(first.secondFactor).toBe("enroll");
    expect(first.enrollmentLink?.status).toBe("sent");

    // もう一度パスワードを確かめると、新しいリンクを送り、前のリンクは使えなくなる(FR-249)。
    const second = await logInAsAdmin(staff.email);
    expect(second.enrollmentLink?.status).toBe("sent");
    const links = await findUsableEnrollmentLinks(staff.authUserId);
    expect(links).toHaveLength(1);

    // リンクのメール(IF-088)には、手段の画面(SCR-028)のリンクと、覚えがないときの再設定(FR-252)を書く。
    if (second.enrollmentLink?.status !== "sent") {
      throw new Error("リンクを記録しなかった");
    }
    const { mailSender, delivered } = fakeMailSender();
    expect(
      await sendNotification(
        createTestNotificationDeps(db, {
          mailSender,
          allowedRecipients: [staff.email],
        }),
        second.enrollmentLink.notificationId,
      ),
    ).toBe("sent");
    expect(delivered[0].mail.to).toBe(staff.email);
    expect(delivered[0].mail.text).toContain(
      `https://example.com/second-factor/methods?token=${links[0].token}`,
    );
    expect(delivered[0].mail.text).toContain(
      "ログインした覚えがない場合は、このリンクを開かずに",
    );

    // 1つ目の画面(first)で、2つ目のリンクを開いて、手段の登録を始める。
    const started = await startEnrollment(
      secondFactorDeps,
      first.tokens,
      links[0].token,
    );
    if (started.status !== "started") {
      throw new Error(`登録を始められなかった: ${started.status}`);
    }
    expect(started.qrCode).toMatch(/^data:image\/svg\+xml/);

    // Supabase の認証が、コードが合ったときに未確認の手段を消すことを確かめるため、未確認の手段をもう1つ作る。
    const { auth: firstAuth } = await listFactors(first.tokens);
    const extra = await firstAuth.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: `extra ${randomUUID()}`,
    });
    if (extra.error) {
      throw extra.error;
    }

    // 違うコードは、間違いとして数える(AUTH-028)。
    expect(
      await finishEnrollment(
        secondFactorDeps,
        first.tokens,
        links[0].token,
        started.factorId,
        wrongTotpCode(started.secret),
      ),
    ).toEqual({ status: "invalid_code" });
    const emailKey = toByteaHex(
      loginThrottleKey(testLinkTokenSecret, staff.email.toLowerCase()),
    );
    const { data: throttle } = await db
      .from("login_throttles")
      .select("second_factor_failures")
      .eq("email_key", emailKey)
      .single();
    expect(throttle?.second_factor_failures).toBe(1);

    const finished = await finishEnrollment(
      secondFactorDeps,
      first.tokens,
      links[0].token,
      started.factorId,
      totpCode(started.secret),
    );
    if (finished.status !== "verified") {
      throw new Error(`登録を終えられなかった: ${finished.status}`);
    }

    // Supabase の認証の動き(議事録_2026_1202)。(a) ログインの状態の ID は変わらない。
    expect(sessionIdOf(finished.tokens.accessToken)).toBe(
      sessionIdOf(first.tokens.accessToken),
    );
    // (b) aal2 でないほかのログインの状態(second)は消える。記録も消す。
    expect(await countAuthSessions(staff.authUserId)).toBe(1);
    expect(await findLoginSessionIds(staff.authUserId)).toEqual([
      sessionIdOf(first.tokens.accessToken),
    ]);
    // (c) 未確認の手段は消え、確認した手段だけが残る。
    const { factors } = await listFactors(finished.tokens);
    expect(factors.map((f) => ({ id: f.id, status: f.status }))).toEqual([
      { id: started.factorId, status: "verified" },
    ]);

    // ログインを終えた。管理者の画面を使える(AUTH-013、AUTH-030)。
    expect(
      await currentLoginStatus(loginDeps, finished.tokens.accessToken),
    ).toEqual({ status: "signed_in", accountKind: "admin" });
    expect(finished.accountKind).toBe("admin");
    // リンクは使ったことになり、2段階目の数は0に戻る。
    expect(await findUsableEnrollmentLinks(staff.authUserId)).toEqual([]);
    const { data: afterThrottle } = await db
      .from("login_throttles")
      .select("second_factor_failures")
      .eq("email_key", emailKey)
      .single();
    expect(afterThrottle?.second_factor_failures).toBe(0);

    // 登録の知らせ(IF-089)を、本人に送る(FR-228)。
    expect(finished.notificationIds).toHaveLength(1);
    const registered = fakeMailSender();
    expect(
      await sendNotification(
        createTestNotificationDeps(db, {
          mailSender: registered.mailSender,
          allowedRecipients: [staff.email],
        }),
        finished.notificationIds[0],
      ),
    ).toBe("sent");
    expect(registered.delivered[0].mail.to).toBe(staff.email);
    expect(registered.delivered[0].mail.subject).toContain(
      "2段階認証の手段が登録されました",
    );

    // 次のログインでは、リンクを送らず、コードを求める(FR-147)。
    const third = await logInAsAdmin(staff.email);
    expect(third.secondFactor).toBe("verify");
    expect(third.enrollmentLink).toBeUndefined();
    // 形の違うコードは、Supabase の認証に送らず、間違いとして数えない。
    expect(
      await verifySecondFactor(secondFactorDeps, third.tokens, "abc"),
    ).toEqual({ status: "invalid_code" });
    const verified = await verifySecondFactor(
      secondFactorDeps,
      third.tokens,
      totpCode(started.secret),
    );
    if (verified.status !== "verified") {
      throw new Error(`コードで終えられなかった: ${verified.status}`);
    }
    // 登録の知らせは、二重に記録しない。2段階目を終えたほかの端末(first)は、ログインしたままである(AUTH-033)。
    expect(verified.notificationIds).toEqual([]);
    expect(await findLoginSessionIds(staff.authUserId)).toEqual(
      [
        sessionIdOf(first.tokens.accessToken),
        sessionIdOf(third.tokens.accessToken),
      ].sort(),
    );
    expect(
      await currentLoginStatus(loginDeps, finished.tokens.accessToken),
    ).toEqual({ status: "signed_in", accountKind: "admin" });
  });

  it("リンクを開いた画面でパスワードを入れたときは、新しいリンクを送らず、開いたリンクが使える(FR-248)。ほかの画面では登録できない(FR-247)", async () => {
    const staff = await createStaff(db, { password });

    const atLogin = await logInAsAdmin(staff.email);
    expect(atLogin.enrollmentLink?.status).toBe("sent");
    const [link] = await findUsableEnrollmentLinks(staff.authUserId);

    // リンクを開いた画面で、パスワードを入れる。
    const atLink = await logInAsAdmin(staff.email, {
      fromEnrollmentLink: true,
    });
    expect(atLink.secondFactor).toBe("enroll");
    expect(atLink.enrollmentLink).toEqual({ status: "not_sent" });
    expect(await findUsableEnrollmentLinks(staff.authUserId)).toEqual([link]);

    // リンクの値を持たない画面は、ログインの途中があっても、登録を始められない。
    expect(
      await startEnrollment(secondFactorDeps, atLogin.tokens, "x".repeat(43)),
    ).toEqual({ status: "link_unusable" });

    // コードの間違いが続いたときは、登録も受け付けない(AUTH-028)。
    const emailKey = toByteaHex(
      loginThrottleKey(testLinkTokenSecret, staff.email.toLowerCase()),
    );
    const { error } = await db.from("login_throttles").upsert({
      email_key: emailKey,
      second_factor_failures: 10,
      last_second_factor_failure_at: new Date().toISOString(),
    });
    if (error) {
      throw error;
    }
    expect(
      await startEnrollment(secondFactorDeps, atLink.tokens, link.token),
    ).toEqual({ status: "locked" });
    expect(
      await verifySecondFactor(secondFactorDeps, atLink.tokens, "123456"),
    ).toEqual({ status: "locked" });
  });
});
