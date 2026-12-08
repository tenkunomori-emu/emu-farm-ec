import { AuthApiError } from "@supabase/supabase-js";

import type { LoginTokens } from "@/modules/account/login";
import type { SecondFactorDeps } from "@/modules/account/second-factor";

// 2段階認証のモジュール(src/modules/account/second-factor.ts、second-factor-methods.ts)の単体テストで、
// Supabase の認証とデータベースの代わりに使う道具。断る分岐を、1つずつ起こすために使う。
// Supabase の認証とデータベースが、実際にその結果を返すことは、結合テスト(tests/integration/second-factor*.test.ts)と
// pgTAP のテストで確かめている。
//
// データベースの関数は、テストが使う分だけ、次のように置き換える。
// - ログインの制限(AUTH-026、AUTH-028): 間違いの数を持ち、止める数(10回)に届いたら、受け付けない。
// - リンクの確かめ(linkStatus と linkOwner で決まる)、アカウントの種類(activeAccountKind で決まる)、確認済みの
//   手段の数(factors で決まる)、確かめ直しから10分の間か(reauthenticationValid で決まる)、ログインの成功の記録:
//   既定の結果を返す。
// - そのほかの関数: fake.rpc に、関数の名前ごとの結果を入れる。fake.rpc に入れた結果は、既定の結果より先に使う。
//   どちらにもない関数を呼ぶと、テストを失敗させる。
//
// Supabase の認証は、authErrors にエラーを入れた操作だけ、そのエラーを返す。

export const AUTH_USER_ID = "00000000-0000-4000-8000-000000000001";
export const OTHER_AUTH_USER_ID = "00000000-0000-4000-8000-000000000002";
export const SESSION_ID = "00000000-0000-4000-8000-0000000000aa";
export const EMAIL = "staff@example.com";
export const PASSWORD = "correct-horse-battery";
export const RIGHT_CODE = "123456";
export const WRONG_CODE = "654321";
// 手段を登録するためのリンクの値(43文字。link-token.ts)。
export const LINK_TOKEN = "a".repeat(43);
// 止める数(AUTH-026、AUTH-028)。
export const FAILURE_LIMIT = 10;
// 6桁の数字でないコード。Supabase の認証に送らずに断る(AUTH-022)。
export const MALFORMED_CODE = "12a456";

// Supabase の認証が、回数の制限で断ったときのエラー。
export function rateLimitedError(): AuthApiError {
  return new AuthApiError("Too many requests", 429, "over_request_rate_limit");
}

// 署名のないアクセストークン。モジュールは、ID を読むだけで、署名は確かめない(login-cookie.ts)。
export function fakeAccessToken(claims: Record<string, unknown>): string {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "none" })}.${encode(claims)}.signature`;
}

export const TOKENS: LoginTokens = {
  accessToken: fakeAccessToken({ sub: AUTH_USER_ID, session_id: SESSION_ID }),
  refreshToken: "refresh-token",
};

// コードが合ったときに、Supabase の認証が返すトークン。ログインの状態の ID は変わらない。
export const NEW_TOKENS: LoginTokens = {
  accessToken: fakeAccessToken({
    sub: AUTH_USER_ID,
    session_id: SESSION_ID,
    aal: "aal2",
  }),
  refreshToken: "new-refresh-token",
};

export type FakeFactor = {
  id: string;
  status: "verified" | "unverified";
  created_at: string;
};

type RpcResult = { data: unknown; error: unknown };

export type Fake = {
  // この画面のログインの状態(account_current_login_status)。null は、ログインしていない。
  loginStatus: {
    status: "signed_in" | "second_factor_required";
    accountKind: "member" | "admin";
  } | null;
  factors: FakeFactor[];
  secondFactorFailures: number;
  passwordFailures: number;
  // 手段を登録するためのリンクの状態(account_check_second_factor_link)。used は、使ったリンクと使えなくしたリンク。
  // usable でないときは、データベースの関数と同じく、アカウントを返さない。
  linkStatus: "usable" | "expired" | "used" | "not_found";
  // usable のリンクが指すアカウント。
  linkOwner: string;
  // 確かめ直しから10分の間か(account_reauthentication_valid)。
  reauthenticationValid: boolean;
  // Supabase の認証が返すアカウントのメールアドレス。null は、メールアドレスのないアカウント。
  email: string | null;
  // リンクが指すアカウントの種類(account_active_account_kind)。null は、退会した会員か外されたスタッフ。
  activeAccountKind: "member" | "admin" | null;
  // Supabase の認証が、操作ごとに返すエラー。入れたときは、その操作でこのエラーを返す。
  authErrors: {
    getUser?: AuthApiError;
    signInWithPassword?: AuthApiError;
    enroll?: AuthApiError;
    challengeAndVerify?: AuthApiError;
  };
  rpc: Record<string, (args: Record<string, unknown>) => RpcResult>;
  calls: { name: string; args: Record<string, unknown> }[];
  // Supabase の認証にコードを送った手段。コードを送らなかったことを確かめるために使う。
  challengedFactorIds: string[];
  // パスワードを確かめた回数(signInWithPassword を呼んだ回数)。
  passwordChecks: number;
};

export function createFake(overrides: Partial<Fake> = {}): {
  fake: Fake;
  deps: SecondFactorDeps;
} {
  const fake: Fake = {
    loginStatus: { status: "signed_in", accountKind: "admin" },
    factors: [
      {
        id: "factor-1",
        status: "verified",
        created_at: "2026-12-01T00:00:00Z",
      },
    ],
    secondFactorFailures: 0,
    passwordFailures: 0,
    linkStatus: "usable",
    linkOwner: AUTH_USER_ID,
    reauthenticationValid: true,
    activeAccountKind: "admin",
    email: EMAIL,
    authErrors: {},
    rpc: {},
    calls: [],
    challengedFactorIds: [],
    passwordChecks: 0,
    ...overrides,
  };

  const defaultRpc: Fake["rpc"] = {
    account_second_factor_allowed: () => ({
      data: fake.secondFactorFailures < FAILURE_LIMIT,
      error: null,
    }),
    account_record_second_factor_failure: () => {
      fake.secondFactorFailures += 1;
      return { data: null, error: null };
    },
    account_login_allowed: () => ({
      data: fake.passwordFailures < FAILURE_LIMIT,
      error: null,
    }),
    account_record_login_failure: () => {
      fake.passwordFailures += 1;
      return { data: null, error: null };
    },
    account_record_login_success: () => ({ data: null, error: null }),
    account_check_second_factor_link: () => ({
      data:
        fake.linkStatus === "usable"
          ? { status: "usable", auth_user_id: fake.linkOwner }
          : { status: fake.linkStatus, auth_user_id: null },
      error: null,
    }),
    account_active_account_kind: () => ({
      data: fake.activeAccountKind,
      error: null,
    }),
    account_verified_factor_count: () => ({
      data: fake.factors.filter((f) => f.status === "verified").length,
      error: null,
    }),
    account_reauthentication_valid: () => ({
      data: fake.reauthenticationValid,
      error: null,
    }),
  };

  const db = {
    rpc: async (name: string, args: Record<string, unknown> = {}) => {
      fake.calls.push({ name, args });
      const handler = fake.rpc[name] ?? defaultRpc[name];
      if (!handler) {
        throw new Error(`置き換えていないデータベースの関数を呼んだ: ${name}`);
      }
      return handler(args);
    },
    auth: {
      getUser: async () =>
        fake.authErrors.getUser
          ? { data: { user: null }, error: fake.authErrors.getUser }
          : {
              data: { user: { id: AUTH_USER_ID, email: fake.email } },
              error: null,
            },
    },
  };

  const createAuthClient = () => ({
    auth: {
      setSession: async () => ({ error: null }),
      signInWithPassword: async ({ password }: { password: string }) => {
        fake.passwordChecks += 1;
        if (fake.authErrors.signInWithPassword) {
          return {
            data: { session: null, user: null },
            error: fake.authErrors.signInWithPassword,
          };
        }
        if (password !== PASSWORD) {
          return {
            data: { session: null, user: null },
            error: new AuthApiError(
              "Invalid login credentials",
              400,
              "invalid_credentials",
            ),
          };
        }
        return {
          data: {
            session: { access_token: "reconfirm-token" },
            user: { id: AUTH_USER_ID },
          },
          error: null,
        };
      },
      admin: {
        signOut: async () => ({ error: null }),
        mfa: {
          listFactors: async () => ({
            data: {
              factors: fake.factors.map((f) => ({
                ...f,
                factor_type: "totp",
                friendly_name: null,
              })),
            },
            error: null,
          }),
        },
      },
      mfa: {
        listFactors: async () => {
          const all = fake.factors.map((f) => ({
            ...f,
            factor_type: "totp",
            friendly_name: null,
          }));
          return {
            data: { all, totp: all.filter((f) => f.status === "verified") },
            error: null,
          };
        },
        unenroll: async ({ factorId }: { factorId: string }) => {
          fake.factors = fake.factors.filter((f) => f.id !== factorId);
          return { error: null };
        },
        enroll: async () => {
          if (fake.authErrors.enroll) {
            return { data: null, error: fake.authErrors.enroll };
          }
          fake.factors.push({
            id: "new-factor",
            status: "unverified",
            created_at: "2026-12-08T00:00:00Z",
          });
          return {
            data: {
              id: "new-factor",
              totp: { qr_code: "data:image/svg+xml;utf-8,", secret: "SECRET" },
            },
            error: null,
          };
        },
        challengeAndVerify: async ({
          factorId,
          code,
        }: {
          factorId: string;
          code: string;
        }) => {
          fake.challengedFactorIds.push(factorId);
          if (fake.authErrors.challengeAndVerify) {
            return { data: null, error: fake.authErrors.challengeAndVerify };
          }
          if (!fake.factors.some((f) => f.id === factorId)) {
            return {
              data: null,
              error: new AuthApiError(
                "Factor not found",
                404,
                "mfa_factor_not_found",
              ),
            };
          }
          if (code !== RIGHT_CODE) {
            return {
              data: null,
              error: new AuthApiError(
                "Invalid TOTP code entered",
                422,
                "mfa_verification_failed",
              ),
            };
          }
          return {
            data: {
              access_token: NEW_TOKENS.accessToken,
              refresh_token: NEW_TOKENS.refreshToken,
            },
            error: null,
          };
        },
      },
    },
  });

  // その人のログインの状態で呼ぶ関数(AUTH-040)。fake.rpc で差し替えられる。呼んだ記録(fake.calls)には残さない
  // (fake.calls は、管理用の鍵で呼んだ関数を確かめるために使う)。
  const defaultUserRpc: Fake["rpc"] = {
    account_current_login_status: () => ({
      data: fake.loginStatus
        ? {
            status: fake.loginStatus.status,
            account_kind: fake.loginStatus.accountKind,
          }
        : { status: null, account_kind: null },
      error: null,
    }),
    // ログインの状態が記録にないときは、null を返す(account_current_login_status と同じ条件)。
    account_current_verified_factor_count: () => ({
      data: fake.loginStatus
        ? fake.factors.filter((f) => f.status === "verified").length
        : null,
      error: null,
    }),
  };

  const createUserClient = () => ({
    rpc: async (name: string, args: Record<string, unknown> = {}) => {
      const handler = fake.rpc[name] ?? defaultUserRpc[name];
      if (!handler) {
        throw new Error(`置き換えていないデータベースの関数を呼んだ: ${name}`);
      }
      return { ...handler(args), status: 200 };
    },
  });

  const deps = {
    createAuthClient,
    db,
    createUserClient,
    linkTokenSecret: "test-link-token-secret",
    now: () => new Date("2026-12-08T00:00:00Z"),
  } as unknown as SecondFactorDeps;

  return { fake, deps };
}

// データベースの関数を呼んだか。
export function calledRpc(fake: Fake, name: string): boolean {
  return fake.calls.some((call) => call.name === name);
}
