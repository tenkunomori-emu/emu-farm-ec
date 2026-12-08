import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  createStaff,
  testLinkTokenSecret,
  uniqueEmail,
} from "../../../tests/support/account-fixtures";
import {
  countAuthSessions,
  createTestSupabase,
  createTestUserClient,
} from "../../../tests/support/supabase";

import {
  currentLoginStatus,
  currentMemberId,
  logIn,
  type LoginDeps,
  type LoginTokens,
  logOut,
  refreshLogin,
} from "./login";
import { sessionIdOf } from "./login-cookie";

// ログイン、ログインの状態の更新、求めのたびの確かめ、ログアウトを、ローカルの Supabase に接続して確かめる(TST-004)。
// どのテストも、そのテストが作った記録だけを使う(TST-023)。
// Supabase の認証は、同じ送り元からのパスワードのログインを、ログインの状態の更新と合わせて数え、5分に150回(一度に30回まで)に
// 制限する(supabase/config.toml の token_refresh)。
// このファイルのログインは、その数を超えないようにする。

const db = createTestSupabase();
const password = "correct-horse-battery";

const deps: LoginDeps = {
  // 求めごとに新しいクライアントを作る(src/lib/supabase/auth.ts と同じ使い方)。
  createAuthClient: () => createTestSupabase(),
  db,
  createUserClient: createTestUserClient,
  linkTokenSecret: testLinkTokenSecret,
  now: () => new Date(),
  newId: randomUUID,
};

// パスワードの分かるアカウントを作る。
async function createAccount(email: string = uniqueEmail()) {
  const { data, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) {
    throw error;
  }
  return { authUserId: data.user.id, email };
}

async function createMember() {
  const account = await createAccount();
  const { data, error } = await db
    .from("members")
    .insert({
      auth_user_id: account.authUserId,
      terms_agreed_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error) {
    throw error;
  }
  return { ...account, memberId: data.id };
}

async function findLoginSessions(authUserId: string) {
  const { data, error } = await db
    .from("login_sessions")
    .select("session_id, second_factor_verified_at")
    .eq("auth_user_id", authUserId);
  if (error) {
    throw error;
  }
  return data;
}

async function logInAs(email: string): Promise<LoginTokens> {
  const result = await logIn(deps, { email, password });
  if (result.status !== "logged_in") {
    throw new Error(`ログインできなかった: ${result.status}`);
  }
  return result.tokens;
}

describe("logIn", () => {
  it("会員は、ログインでき、ログインの状態が記録される(FR-145、AUTH-029)", async () => {
    const member = await createMember();

    const tokens = await logInAs(member.email);

    const sessions = await findLoginSessions(member.authUserId);
    expect(sessions).toEqual([
      {
        session_id: sessionIdOf(tokens.accessToken),
        second_factor_verified_at: null,
      },
    ]);
    expect(await currentMemberId(deps, tokens.accessToken)).toBe(
      member.memberId,
    );
  });

  it("パスワードが違うと、ログインできない", async () => {
    const member = await createMember();

    const result = await logIn(deps, {
      email: member.email,
      password: "wrong-password",
    });

    expect(result).toEqual({ status: "failed" });
    expect(await findLoginSessions(member.authUserId)).toEqual([]);
  });

  it("確認を待っている申し込みは、パスワードが正しくても、パスワードの間違いと同じ結果になる(AUTH-012、AUTH-019)", async () => {
    const pending = await createAccount();

    const result = await logIn(deps, { email: pending.email, password });

    expect(result).toEqual({ status: "failed" });
    expect(await findLoginSessions(pending.authUserId)).toEqual([]);
    // Supabase の認証の側のログインの状態も、終わらせている。
    expect(await countAuthSessions(pending.authUserId)).toBe(0);
  });

  it("退会した会員は、パスワードの間違いと同じ結果になる(FR-161)", async () => {
    const member = await createMember();
    const { error } = await db
      .from("members")
      .update({ withdrawn_at: new Date().toISOString() })
      .eq("id", member.memberId);
    if (error) {
      throw error;
    }

    const result = await logIn(deps, { email: member.email, password });

    expect(result).toEqual({ status: "failed" });
    expect(await findLoginSessions(member.authUserId)).toEqual([]);
    expect(await countAuthSessions(member.authUserId)).toBe(0);
  });
});

// 外したスタッフと、1時間を過ぎたログインの途中は、データベースのテスト(supabase/tests/database/admins.test.sql)で確かめる。
// Supabase の認証のログインの回数の制限を超えないよう、ここでは、入口ごとの分け方だけを確かめる。
describe("logIn(管理者の入口)", () => {
  it("管理者は、管理者の入口でパスワードを確かめると、ログインの途中になる(FR-146、AUTH-023、AUTH-029)", async () => {
    const staff = await createStaff(db, { password });

    const result = await logIn(deps, { email: staff.email, password }, "admin");
    if (result.status !== "logged_in") {
      throw new Error(`ログインできなかった: ${result.status}`);
    }
    // ログインを終えていないため、再設定のあとの印は使えなくしない(AUTH-027)。
    expect(result.resetMarkerUsed).toBe(false);

    const sessions = await findLoginSessions(staff.authUserId);
    expect(sessions).toEqual([
      {
        session_id: sessionIdOf(result.tokens.accessToken),
        second_factor_verified_at: null,
      },
    ]);
    // 2段階目を終えるまで、管理者の画面は使えない(AUTH-013)。会員としても受け付けない。
    expect(await currentLoginStatus(deps, result.tokens.accessToken)).toEqual({
      status: "second_factor_required",
      accountKind: "admin",
    });
    expect(await currentMemberId(deps, result.tokens.accessToken)).toBeNull();
  });

  it("会員は、管理者の入口から、パスワードが正しくてもログインできない(AUTH-011、AUTH-012)", async () => {
    const member = await createMember();

    const result = await logIn(
      deps,
      { email: member.email, password },
      "admin",
    );

    expect(result).toEqual({ status: "failed" });
    expect(await findLoginSessions(member.authUserId)).toEqual([]);
    expect(await countAuthSessions(member.authUserId)).toBe(0);
  });

  it("管理者は、会員の入口から、パスワードが正しくてもログインできない(AUTH-011、AUTH-012)", async () => {
    const staff = await createStaff(db, { password });

    const result = await logIn(deps, { email: staff.email, password });

    expect(result).toEqual({ status: "failed" });
    expect(await findLoginSessions(staff.authUserId)).toEqual([]);
    expect(await countAuthSessions(staff.authUserId)).toBe(0);
  });
});

describe("currentLoginStatus", () => {
  it("署名の正しくないアクセストークンは、ログインの状態ではない", async () => {
    expect(await currentLoginStatus(deps, "not-a-token")).toBeNull();
  });
});

describe("currentMemberId", () => {
  it("サイトが記録していない、Supabase の認証のログインの状態は、受け付けない(AUTH-030)", async () => {
    const member = await createMember();
    const { data, error } = await createTestSupabase().auth.signInWithPassword({
      email: member.email,
      password,
    });
    if (error) {
      throw error;
    }

    expect(await currentMemberId(deps, data.session.access_token)).toBeNull();
  });

  it("ログインのあとに退会した会員は、受け付けない(AUTH-030)", async () => {
    const member = await createMember();
    const tokens = await logInAs(member.email);
    const { error } = await db
      .from("members")
      .update({ withdrawn_at: new Date().toISOString() })
      .eq("id", member.memberId);
    if (error) {
      throw error;
    }

    expect(await currentMemberId(deps, tokens.accessToken)).toBeNull();
  });

  it("署名の正しくないアクセストークンは、受け付けない", async () => {
    expect(await currentMemberId(deps, "not-a-jwt")).toBeNull();
  });
});

describe("refreshLogin", () => {
  it("アクセストークンを更新しても、ログインの状態は同じで、受け付けられる(AUTH-033)", async () => {
    const member = await createMember();
    const tokens = await logInAs(member.email);

    const result = await refreshLogin(deps, tokens.refreshToken);

    if (result.status !== "refreshed") {
      throw new Error(`更新できなかった: ${result.status}`);
    }
    expect(result.tokens.refreshToken).not.toBe(tokens.refreshToken);
    expect(sessionIdOf(result.tokens.accessToken)).toBe(
      sessionIdOf(tokens.accessToken),
    );
    expect(await currentMemberId(deps, result.tokens.accessToken)).toBe(
      member.memberId,
    );
  });

  it("形の正しくないリフレッシュトークンは、invalid を返す", async () => {
    expect(await refreshLogin(deps, randomUUID())).toEqual({
      status: "invalid",
    });
  });

  it("形は正しいが、Supabase の認証にないリフレッシュトークンは、invalid を返す", async () => {
    const unknownToken = randomUUID().replaceAll("-", "").slice(0, 12);

    expect(await refreshLogin(deps, unknownToken)).toEqual({
      status: "invalid",
    });
  });
});

// Supabase の認証が、アクセストークンの更新を断るときに返すエラーコードを、ローカルの Supabase で確かめる(AUTH-047)。
// refreshLogin は、ここで確かめたエラーコードで、リフレッシュトークンが使えないか(invalid)を判断する。
// Supabase の版を上げて、返るエラーコードが変わったときは、このテストが失敗する。
describe("Supabase の認証が、更新を断るときに返すエラーコード(AUTH-047)", () => {
  async function refreshErrorCode(refreshToken: string): Promise<string> {
    const { error } = await createTestSupabase().auth.refreshSession({
      refresh_token: refreshToken,
    });
    if (!error) {
      return "エラーなし(更新できた)";
    }
    return error.code ?? `エラーコードなし(${error.name}、${error.status})`;
  }

  it("形の正しくないリフレッシュトークンは、validation_failed を返す", async () => {
    expect(await refreshErrorCode(randomUUID())).toBe("validation_failed");
  });

  // 12文字の英小文字と数字は、Supabase の認証が受け付けるリフレッシュトークンの形の1つである。
  it("形は正しいが、Supabase の認証にないリフレッシュトークンは、refresh_token_not_found を返す", async () => {
    const unknownToken = randomUUID().replaceAll("-", "").slice(0, 12);

    expect(await refreshErrorCode(unknownToken)).toBe(
      "refresh_token_not_found",
    );
  });

  it("ログアウトしたあとのリフレッシュトークンは、refresh_token_not_found を返す", async () => {
    const member = await createMember();
    const tokens = await logInAs(member.email);

    await logOut(deps, tokens.accessToken);

    expect(await refreshErrorCode(tokens.refreshToken)).toBe(
      "refresh_token_not_found",
    );
  });

  // 更新で置き換わったリフレッシュトークンは、10秒の間(supabase/config.toml の refresh_token_reuse_interval)は使える。
  // 今のリフレッシュトークンの1つ前のものは、10秒を過ぎても使える(Supabase の公式ページ「User sessions」)。
  // そのため、2回更新して2つ前のものにし、10秒を過ぎてから使う。
  it("更新で置き換わった、2つ前のリフレッシュトークンを、10秒を過ぎてから使うと、refresh_token_already_used を返す", async () => {
    const member = await createMember();
    const first = await logInAs(member.email);
    const second = await refreshLogin(deps, first.refreshToken);
    if (second.status !== "refreshed") {
      throw new Error(`更新できなかった: ${second.status}`);
    }
    const third = await refreshLogin(deps, second.tokens.refreshToken);
    if (third.status !== "refreshed") {
      throw new Error(`更新できなかった: ${third.status}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 11_000));

    expect(await refreshErrorCode(first.refreshToken)).toBe(
      "refresh_token_already_used",
    );
    expect(await refreshLogin(deps, first.refreshToken)).toEqual({
      status: "invalid",
    });
  }, 30_000);
});

describe("logOut", () => {
  it("操作をした画面のログインの状態だけを終わらせる(AUTH-031)", async () => {
    const member = await createMember();
    const first = await logInAs(member.email);
    const second = await logInAs(member.email);

    await logOut(deps, first.accessToken);

    expect(await currentMemberId(deps, first.accessToken)).toBeNull();
    expect(await refreshLogin(deps, first.refreshToken)).toEqual({
      status: "invalid",
    });
    expect(await findLoginSessions(member.authUserId)).toEqual([
      {
        session_id: sessionIdOf(second.accessToken),
        second_factor_verified_at: null,
      },
    ]);
    expect(await countAuthSessions(member.authUserId)).toBe(1);
    expect(await currentMemberId(deps, second.accessToken)).toBe(
      member.memberId,
    );
  });
});
