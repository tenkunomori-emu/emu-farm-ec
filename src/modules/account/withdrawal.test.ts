import { randomUUID } from "node:crypto";

import { AuthApiError } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createMember,
  testLinkTokenSecret,
} from "../../../tests/support/account-fixtures";
import {
  countAuthSessions,
  countMemberAddresses,
  createTestSupabase,
  createTestUserClient,
  insertLoginSession,
  openTestDatabase,
  waitUntilLockWaiting,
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
    expect(await countMemberAddresses(member.memberId)).toBe(0);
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

// 送り先の保存と退会を、2つの接続で同時に呼ぶ(TST-005)。退会の書き込み(account_withdraw_member)は、
// 送り先の保存と同じ会員ごとのロックを取ってから送り先を消す。保存が先でも退会が先でも、退会した会員の送り先は残らず、
// 2つの書き込みが互いに待ち合って止まらないことを確かめる。作りは、Issue #265 の「補足」にある。
// ログインの状態は、Supabase の認証の回数の制限を使わないよう、データベースに直接作る(insertLoginSession)。
describe("送り先の保存と、同時の退会", () => {
  async function setUp() {
    const member = await createMember(db, { password });
    const sessionId = await insertLoginSession(member.authUserId, {
      createdAt: new Date(),
    });
    const saving = openTestDatabase();
    const withdrawing = openTestDatabase();
    const watching = openTestDatabase();
    return { member, sessionId, saving, withdrawing, watching };
  }

  // 送り先の保存の接続を、その会員のログインの状態の立場にする(トランザクションの中だけ)。
  async function actAsMember(
    tx: Awaited<ReturnType<ReturnType<typeof openTestDatabase>["reserve"]>>,
    authUserId: string,
    sessionId: string,
  ) {
    await tx`set local role authenticated`;
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({
      sub: authUserId,
      session_id: sessionId,
      role: "authenticated",
    })}, true)`;
  }

  function addAddress(
    tx: Awaited<ReturnType<ReturnType<typeof openTestDatabase>["reserve"]>>,
  ) {
    return tx<{ status: string }[]>`
      select (public.member_add_address('自宅', '0600001', 1::smallint, '札幌市中央区北1条西1', '0111234567', true)).status
    `;
  }

  function withdraw(
    tx: Awaited<ReturnType<ReturnType<typeof openTestDatabase>["reserve"]>>,
    sessionId: string,
    authUserId: string,
    email: string,
  ) {
    return tx<{ result: string }[]>`
      select public.account_withdraw_member(${sessionId}, ${authUserId}, ${emailKeyOf(email)}::bytea) as result
    `;
  }

  it("送り先の保存が先のときは、退会が保存の確定を待ってから送り先を消し、送り先は残らない(NFR-008)", async () => {
    const { member, sessionId, saving, withdrawing, watching } = await setUp();
    try {
      const save = await saving.reserve();
      const leave = await withdrawing.reserve();
      await save`begin`;
      await actAsMember(save, member.authUserId, sessionId);
      expect((await addAddress(save))[0].status).toBe("saved");

      const [{ pid }] = await leave<
        { pid: number }[]
      >`select pg_backend_pid() as pid`;
      const withdrawal = withdraw(
        leave,
        sessionId,
        member.authUserId,
        member.email,
      ).execute();
      await waitUntilLockWaiting(watching, pid);
      await save`commit`;

      expect((await withdrawal)[0].result).toBe("withdrawn");
      expect(await countMemberAddresses(member.memberId)).toBe(0);
      save.release();
      leave.release();
    } finally {
      await Promise.all([saving.end(), withdrawing.end(), watching.end()]);
    }
  });

  it("退会が先のときは、送り先の保存が退会の確定を待ってから行ごとの決まりで止まり、送り先は残らない(NFR-008)", async () => {
    const { member, sessionId, saving, withdrawing, watching } = await setUp();
    try {
      const save = await saving.reserve();
      const leave = await withdrawing.reserve();
      await leave`begin`;
      expect(
        (await withdraw(leave, sessionId, member.authUserId, member.email))[0]
          .result,
      ).toBe("withdrawn");

      await save`begin`;
      await actAsMember(save, member.authUserId, sessionId);
      const [{ pid }] = await save<
        { pid: number }[]
      >`select pg_backend_pid() as pid`;
      const saved = addAddress(save).execute();
      // 保存の失敗を、待つ前に拾っておく(拾わないと、確定の前に誤りが出たときに、テストが止まる)。
      const savedResult = saved.then(
        () => null,
        (error: { code?: string }) => error.code ?? "unknown",
      );
      await waitUntilLockWaiting(watching, pid);
      await leave`commit`;

      expect(await savedResult).toBe("42501");
      await save`rollback`;
      expect(await countMemberAddresses(member.memberId)).toBe(0);
      expect((await findMember(member.memberId)).withdrawn_at).not.toBeNull();
      save.release();
      leave.release();
    } finally {
      await Promise.all([saving.end(), withdrawing.end(), watching.end()]);
    }
  });
});
