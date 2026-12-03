import { randomUUID } from "node:crypto";

import { AuthApiError } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createMember,
  testLinkTokenSecret,
} from "../../../tests/support/account-fixtures";
import {
  countAuthSessions,
  createTestSupabase,
  createTestUserClient,
} from "../../../tests/support/supabase";

import { currentMemberId, logIn, type LoginDeps } from "./login";
import { loginThrottleKey, toByteaHex } from "./login-throttle";
import { addMemberAddress } from "./member-addresses";
import { withdrawMember, type WithdrawalDeps } from "./withdrawal";

// 会員の退会(FR-157、FR-161、FR-162、NFR-008、AUTH-034、AUTH-045)を、ローカルの Supabase に接続して確かめる(TST-004)。
// どのテストも、そのテストが作った記録だけを使う(TST-023)。
// ログインと退会のパスワードの確かめは、Supabase の認証の回数の制限(supabase/config.toml の token_refresh)に
// 数えられるため、1つのテストで少なくする。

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

const deps: WithdrawalDeps = {
  createAuthClient: () => createTestSupabase(),
  db,
  createUserClient: createTestUserClient,
  linkTokenSecret: testLinkTokenSecret,
};

afterEach(() => {
  vi.restoreAllMocks();
});

async function logInAs(email: string): Promise<string> {
  const result = await logIn(loginDeps, { email, password });
  if (result.status !== "logged_in") {
    throw new Error(`ログインできなかった: ${result.status}`);
  }
  return result.tokens.accessToken;
}

async function findMember(memberId: string) {
  const { data, error } = await db
    .from("members")
    .select("auth_user_id, withdrawn_at")
    .eq("id", memberId)
    .single();
  if (error) {
    throw error;
  }
  return data;
}

async function authUserExists(authUserId: string): Promise<boolean> {
  const { error } = await db.auth.admin.getUserById(authUserId);
  if (error && error.status !== 404) {
    throw error;
  }
  return error === null;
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

function emailKeyOf(email: string): string {
  return toByteaHex(loginThrottleKey(testLinkTokenSecret, email.toLowerCase()));
}

async function passwordFailures(email: string): Promise<number> {
  const { data, error } = await db
    .from("login_throttles")
    .select("password_failures")
    .eq("email_key", emailKeyOf(email))
    .maybeSingle();
  if (error) {
    throw error;
  }
  return data?.password_failures ?? 0;
}

describe("withdrawMember", () => {
  it("パスワードを入れ直すと退会でき、送り先とアカウントが消え、同じメールアドレスで新しく申し込める(FR-157、FR-162、NFR-008、AUTH-034)", async () => {
    const member = await createMember(db, { password });
    const accessToken = await logInAs(member.email);
    const saved = await addMemberAddress(
      { createUserClient: createTestUserClient },
      accessToken,
      {
        recipientName: "自宅",
        postalCode: "0600001",
        prefectureCode: 1,
        addressLine: "札幌市中央区北1条西1",
        building: null,
        phone: "0111234567",
        makeDefault: true,
      },
    );
    expect(saved.status).toBe("saved");

    const result = await withdrawMember(deps, accessToken, password);

    expect(result).toEqual({ status: "withdrawn" });
    const row = await findMember(member.memberId);
    expect(row.withdrawn_at).not.toBeNull();
    // 会員の行は残り、アカウントを消したため、アカウントを指さない(AUTH-034)。
    expect(row.auth_user_id).toBeNull();
    expect(await authUserExists(member.authUserId)).toBe(false);
    const addresses = await db
      .from("member_addresses")
      .select("id")
      .eq("member_id", member.memberId);
    expect(addresses.error).toBeNull();
    expect(addresses.data).toEqual([]);
    // 退会したあと、同じメールアドレスは、新しい申し込みとして扱う(FR-162)。
    expect(await registrationKind(member.email)).toBe("new");
  });

  it("退会すると、この画面とほかの画面のログインの状態が終わり、ログインできない(FR-161、AUTH-031)", async () => {
    const member = await createMember(db, { password });
    const accessToken = await logInAs(member.email);
    const otherAccessToken = await logInAs(member.email);

    expect(await withdrawMember(deps, accessToken, password)).toEqual({
      status: "withdrawn",
    });

    expect(await currentMemberId(loginDeps, accessToken)).toBeNull();
    expect(await currentMemberId(loginDeps, otherAccessToken)).toBeNull();
    expect(await logIn(loginDeps, { email: member.email, password })).toEqual({
      status: "failed",
    });
  });

  it("パスワードが違うと退会せず、間違いを数える(AUTH-026、AUTH-045)", async () => {
    const member = await createMember(db, { password });
    const accessToken = await logInAs(member.email);

    const result = await withdrawMember(deps, accessToken, "wrong-password");

    expect(result).toEqual({ status: "failed" });
    expect((await findMember(member.memberId)).withdrawn_at).toBeNull();
    expect(await passwordFailures(member.email)).toBe(1);
    expect(await currentMemberId(loginDeps, accessToken)).toBe(member.memberId);
  });

  it("パスワードの間違いが続いて止めている間は、正しいパスワードでも退会しない(AUTH-026、AUTH-045)", async () => {
    const member = await createMember(db, { password });
    const accessToken = await logInAs(member.email);
    for (let i = 0; i < 10; i += 1) {
      const { error } = await db.rpc("account_record_login_failure", {
        p_email_key: emailKeyOf(member.email),
      });
      expect(error).toBeNull();
    }

    const result = await withdrawMember(deps, accessToken, password);

    expect(result).toEqual({ status: "locked" });
    expect((await findMember(member.memberId)).withdrawn_at).toBeNull();
  });

  it("アカウントを消せなかったときも退会は終わり、アカウントが消えるまで、同じメールアドレスの申し込みを受け付けない(AUTH-038)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const member = await createMember(db, { password });
    const accessToken = await logInAs(member.email);
    const failingDb = createTestSupabase();
    vi.spyOn(failingDb.auth.admin, "deleteUser").mockResolvedValue({
      data: { user: null },
      error: new AuthApiError("消せない", 500, "unexpected_failure"),
    });

    const result = await withdrawMember(
      { ...deps, db: failingDb },
      accessToken,
      password,
    );

    expect(result).toEqual({ status: "withdrawn" });
    const row = await findMember(member.memberId);
    expect(row.withdrawn_at).not.toBeNull();
    expect(row.auth_user_id).toBe(member.authUserId);
    expect(await countAuthSessions(member.authUserId)).toBe(0);
    expect(await registrationKind(member.email)).toBe("withdrawing");
    expect(await logIn(loginDeps, { email: member.email, password })).toEqual({
      status: "failed",
    });
  });

  it("ログインしていない画面では、パスワードを確かめず、退会しない", async () => {
    const result = await withdrawMember(deps, "not-a-token", password);

    expect(result).toEqual({ status: "not_signed_in" });
  });
});
