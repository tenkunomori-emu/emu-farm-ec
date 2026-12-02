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
import {
  finishAddition,
  getSecondFactorMethods,
  reauthenticateForAddition,
  removeFactor,
  startAddition,
} from "@/modules/account/second-factor-methods";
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
  setReauthenticatedAt,
} from "../support/supabase";
import { totpCode, wrongTotpCode } from "../support/totp";

// 2段階認証の手段の追加と削除(FR-226〜FR-228、FR-244、FR-250、FR-251)を、「会員とログイン」「知らせ」と、
// ローカルの Supabase の認証をつないで確かめる(基本設計書の TST-002)。作りは、議事録_2026_1202 の
// 【2段階認証の手段の追加と削除の作り(Issue #249)】にある。認証アプリの代わりに、テストの道具(tests/support/totp.ts)で
// コードを作る。管理者は、スタッフで作る(TST-023)。確かめ直しは、パスワードのログインを1回使う。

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

// 時計を止め、どの手段も同じ秒に登録したことにする。手段の名前には登録した日時(秒まで)を入れるため、
// 名前が重ならないように番号を足すことを、あわせて確かめる。
const startedAt = new Date();

const deps: SecondFactorDeps = {
  createAuthClient: () => createTestSupabase(),
  db,
  createUserClient: createTestUserClient,
  linkTokenSecret: testLinkTokenSecret,
  now: () => startedAt,
};

type SignedIn = { tokens: LoginTokens; factorId: string; secret: string };

async function logInAsAdmin(email: string) {
  const result = await logIn(loginDeps, { email, password }, "admin");
  if (result.status !== "logged_in") {
    throw new Error(`ログインできなかった: ${result.status}`);
  }
  return result;
}

// 管理者のログインから、手段を登録するためのリンクで最初の手段を登録し、ログインを終えた画面を返す。
async function signInWithFirstFactor(
  email: string,
  authUserId: string,
): Promise<SignedIn> {
  const login = await logInAsAdmin(email);
  const { data: link, error } = await db
    .from("expiring_links")
    .select("id")
    .eq("purpose", "second_factor_enrollment")
    .eq("auth_user_id", authUserId)
    .is("used_at", null)
    .is("revoked_at", null)
    .single();
  if (error) {
    throw error;
  }
  const linkToken = createLinkToken(testLinkTokenSecret, link.id);
  const started = await startEnrollment(deps, login.tokens, linkToken);
  if (started.status !== "started") {
    throw new Error(`登録を始められなかった: ${started.status}`);
  }
  const finished = await finishEnrollment(
    deps,
    login.tokens,
    linkToken,
    started.factorId,
    totpCode(started.secret),
  );
  if (finished.status !== "verified") {
    throw new Error(`登録を終えられなかった: ${finished.status}`);
  }
  return {
    tokens: finished.tokens,
    factorId: started.factorId,
    secret: started.secret,
  };
}

// 確かめ直しをして、2つ目の手段を足す。
async function addFactor(signedIn: SignedIn): Promise<SignedIn> {
  const reauthenticated = await reauthenticateForAddition(
    deps,
    signedIn.tokens,
    password,
    totpCode(signedIn.secret),
  );
  if (reauthenticated.status !== "reauthenticated") {
    throw new Error(`確かめ直せなかった: ${reauthenticated.status}`);
  }
  const started = await startAddition(deps, reauthenticated.tokens);
  if (started.status !== "started") {
    throw new Error(`追加を始められなかった: ${started.status}`);
  }
  const finished = await finishAddition(
    deps,
    reauthenticated.tokens,
    started.factorId,
    totpCode(started.secret),
  );
  if (finished.status !== "added") {
    throw new Error(`追加を終えられなかった: ${finished.status}`);
  }
  return {
    tokens: finished.tokens,
    factorId: started.factorId,
    secret: started.secret,
  };
}

async function readThrottle(email: string) {
  const { data, error } = await db
    .from("login_throttles")
    .select("password_failures, second_factor_failures")
    .eq(
      "email_key",
      toByteaHex(loginThrottleKey(testLinkTokenSecret, email.toLowerCase())),
    )
    .single();
  if (error) {
    throw error;
  }
  return data;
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

describe("2段階認証の手段の追加", () => {
  it("パスワードと今の手段のコードで確かめ直してから10分の間だけ、2つ目の手段を足せる。足すと登録の知らせを記録する(FR-226、FR-228、FR-251)", async () => {
    const staff = await createStaff(db, { password });
    const signedIn = await signInWithFirstFactor(staff.email, staff.authUserId);

    // 手段が1つの人に、2つ目の登録を勧めるため、一覧を返す(FR-227)。確かめ直す前は、追加を受け付けない。
    const before = await getSecondFactorMethods(
      deps,
      signedIn.tokens.accessToken,
    );
    expect(before?.factors.map((f) => f.id)).toEqual([signedIn.factorId]);
    expect(before?.additionAllowed).toBe(false);
    expect(await startAddition(deps, signedIn.tokens)).toEqual({
      status: "reauthentication_required",
    });

    // パスワードが違うときは、コードを Supabase の認証に送らない。合うコードでも通らず、パスワードの間違いだけを数える(AUTH-026)。
    expect(
      await reauthenticateForAddition(
        deps,
        signedIn.tokens,
        "wrong-password-0000",
        totpCode(signedIn.secret),
      ),
    ).toEqual({ status: "failed" });
    expect(await readThrottle(staff.email)).toEqual({
      password_failures: 1,
      second_factor_failures: 0,
    });

    // コードが違うときは、コードの間違いを数える(AUTH-028)。パスワードは合ったため、パスワードの数は0に戻る。
    expect(
      await reauthenticateForAddition(
        deps,
        signedIn.tokens,
        password,
        wrongTotpCode(signedIn.secret),
      ),
    ).toEqual({ status: "failed" });
    expect(await readThrottle(staff.email)).toEqual({
      password_failures: 0,
      second_factor_failures: 1,
    });

    // 両方が合うと、新しいトークンが出る。ログインの状態の ID は変わらない(議事録_2026_1202 の (a))。
    const reauthenticated = await reauthenticateForAddition(
      deps,
      signedIn.tokens,
      password,
      totpCode(signedIn.secret),
    );
    if (reauthenticated.status !== "reauthenticated") {
      throw new Error(`確かめ直せなかった: ${reauthenticated.status}`);
    }
    expect(reauthenticated.tokens.refreshToken).not.toBe(
      signedIn.tokens.refreshToken,
    );
    expect(sessionIdOf(reauthenticated.tokens.accessToken)).toBe(
      sessionIdOf(signedIn.tokens.accessToken),
    );
    // 確かめ直しが通ると、コードの間違いの数は0に戻る。
    expect((await readThrottle(staff.email)).second_factor_failures).toBe(0);
    const tokens = reauthenticated.tokens;
    expect(
      (await getSecondFactorMethods(deps, tokens.accessToken))?.additionAllowed,
    ).toBe(true);

    // 確かめ直しから10分を過ぎると、追加を受け付けない。10分の中なら受け付ける。
    const sessionId = sessionIdOf(tokens.accessToken) ?? "";
    await setReauthenticatedAt(sessionId, new Date(Date.now() - 11 * 60_000));
    expect(await startAddition(deps, tokens)).toEqual({
      status: "reauthentication_required",
    });
    await setReauthenticatedAt(sessionId, new Date(Date.now() - 9 * 60_000));
    const started = await startAddition(deps, tokens);
    if (started.status !== "started") {
      throw new Error(`追加を始められなかった: ${started.status}`);
    }
    expect(started.qrCode).toMatch(/^data:image\/svg\+xml/);

    expect(
      await finishAddition(
        deps,
        tokens,
        started.factorId,
        wrongTotpCode(started.secret),
      ),
    ).toEqual({ status: "invalid_code" });
    expect((await readThrottle(staff.email)).second_factor_failures).toBe(1);

    const added = await finishAddition(
      deps,
      tokens,
      started.factorId,
      totpCode(started.secret),
    );
    if (added.status !== "added") {
      throw new Error(`追加を終えられなかった: ${added.status}`);
    }

    // 追加を終えると、その確かめは使えなくなる。手段は2つになる。
    const after = await getSecondFactorMethods(deps, added.tokens.accessToken);
    expect(after?.factors.map((f) => f.id)).toEqual([
      signedIn.factorId,
      started.factorId,
    ]);
    expect(after?.additionAllowed).toBe(false);

    // 登録の知らせ(IF-089)を、本人に送る(FR-228)。
    expect(added.notificationIds).toHaveLength(1);
    const { mailSender, delivered } = fakeMailSender();
    expect(
      await sendNotification(
        createTestNotificationDeps(db, {
          mailSender,
          allowedRecipients: [staff.email],
        }),
        added.notificationIds[0],
      ),
    ).toBe("sent");
    expect(delivered[0].mail.to).toBe(staff.email);
    expect(delivered[0].mail.subject).toContain(
      "2段階認証の手段が登録されました",
    );
  });
});

describe("2段階認証の手段の削除", () => {
  it("パスワードと残す手段のコードで1つを消すと、ほかの画面のログインの状態が終わり、削除の知らせを記録する。最後の1つは消せない(FR-228、FR-244、FR-250、FR-251)", async () => {
    const staff = await createStaff(db, { password });
    const first = await signInWithFirstFactor(staff.email, staff.authUserId);

    // 手段が1つのときは、消せない(FR-244)。
    expect(
      await removeFactor(
        deps,
        first.tokens,
        first.factorId,
        password,
        totpCode(first.secret),
      ),
    ).toEqual({ status: "last_factor" });

    // 1つ目の手段と同じ秒に追加を始めても、手段の名前は重ならない(名前が重なると、Supabase の認証は登録を誤りにする)。
    const second = await addFactor(first);
    const names = (
      await getSecondFactorMethods(deps, second.tokens.accessToken)
    )?.factors.map((f) => f.name);
    expect(names?.[1]).toBe(`${names?.[0]} (2)`);

    // ほかの画面で、どちらの手段でもログインを終えられる。ここでは、1つ目の手段のコードで終える。
    const otherLogin = await logInAsAdmin(staff.email);
    const other = await verifySecondFactor(
      deps,
      otherLogin.tokens,
      totpCode(first.secret),
    );
    if (other.status !== "verified") {
      throw new Error(`ほかの画面でログインできなかった: ${other.status}`);
    }

    // 消す手段のコードでは、確かめに通らない。コードは、残す手段にだけ送る。
    expect(
      await removeFactor(
        deps,
        second.tokens,
        first.factorId,
        password,
        totpCode(first.secret),
      ),
    ).toEqual({ status: "failed" });

    // 残す手段のコードで、消せる。
    const removed = await removeFactor(
      deps,
      second.tokens,
      first.factorId,
      password,
      totpCode(second.secret),
    );
    if (removed.status !== "removed") {
      throw new Error(`消せなかった: ${removed.status}`);
    }
    expect(sessionIdOf(removed.tokens.accessToken)).toBe(
      sessionIdOf(first.tokens.accessToken),
    );

    // この画面を除く、その人のログインの状態は、Supabase の認証の記録もサイトの記録も消える(FR-250、AUTH-031)。
    expect(await countAuthSessions(staff.authUserId)).toBe(1);
    expect(await findLoginSessionIds(staff.authUserId)).toEqual([
      sessionIdOf(first.tokens.accessToken),
    ]);
    expect(
      await currentLoginStatus(loginDeps, other.tokens.accessToken),
    ).toBeNull();
    expect(
      await currentLoginStatus(loginDeps, removed.tokens.accessToken),
    ).toEqual({ status: "signed_in", accountKind: "admin" });

    // 残りは、残した手段だけになる。最後の1つは消せない。消した手段は、もう見つからない。
    expect(
      (
        await getSecondFactorMethods(deps, removed.tokens.accessToken)
      )?.factors.map((f) => f.id),
    ).toEqual([second.factorId]);
    expect(
      await removeFactor(
        deps,
        removed.tokens,
        second.factorId,
        password,
        totpCode(second.secret),
      ),
    ).toEqual({ status: "last_factor" });
    expect(
      await removeFactor(
        deps,
        removed.tokens,
        first.factorId,
        password,
        totpCode(second.secret),
      ),
    ).toEqual({ status: "not_found" });

    // 削除の知らせ(IF-089)を、本人に送る。
    expect(removed.notificationIds).toHaveLength(1);
    const { mailSender, delivered } = fakeMailSender();
    expect(
      await sendNotification(
        createTestNotificationDeps(db, {
          mailSender,
          allowedRecipients: [staff.email],
        }),
        removed.notificationIds[0],
      ),
    ).toBe("sent");
    expect(delivered[0].mail.to).toBe(staff.email);
    expect(delivered[0].mail.subject).toContain(
      "2段階認証の手段が削除されました",
    );
    // 残った手段が他人のものだと、本人は再設定のあともログインできないため、管理者への連絡を案内する(FR-234、FR-235)。
    expect(delivered[0].mail.text).toContain("管理者に連絡してください");
  });
});
