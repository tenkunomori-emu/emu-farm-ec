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
// - リンクの確かめ(linkOwner で決まる)、アカウントの種類(いつも admin)、確かめ直しから10分の間か
//   (reauthenticationValid で決まる)、ログインの成功の記録: 既定の結果を返す。
// - そのほかの関数: fake.rpc に、関数の名前ごとの結果を入れる。fake.rpc に入れた結果は、既定の結果より先に使う。
//   どちらにもない関数を呼ぶと、テストを失敗させる。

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
  // 手段を登録するためのリンクが指すアカウント。null は、使えないリンク。
  linkOwner: string | null;
  // 確かめ直しから10分の間か(account_reauthentication_valid)。
  reauthenticationValid: boolean;
  rpc: Record<string, (args: Record<string, unknown>) => RpcResult>;
  calls: { name: string; args: Record<string, unknown> }[];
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
    linkOwner: AUTH_USER_ID,
    reauthenticationValid: true,
    rpc: {},
    calls: [],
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
      data: fake.linkOwner
        ? { status: "usable", auth_user_id: fake.linkOwner }
        : { status: "unusable", auth_user_id: null },
      error: null,
    }),
    account_active_account_kind: () => ({ data: "admin", error: null }),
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
      getUser: async () => ({
        data: { user: { id: AUTH_USER_ID, email: EMAIL } },
        error: null,
      }),
    },
  };

  const createAuthClient = () => ({
    auth: {
      setSession: async () => ({ error: null }),
      signInWithPassword: async ({ password }: { password: string }) =>
        password === PASSWORD
          ? {
              data: {
                session: { access_token: "reconfirm-token" },
                user: { id: AUTH_USER_ID },
              },
              error: null,
            }
          : {
              data: { session: null, user: null },
              error: new AuthApiError(
                "Invalid login credentials",
                400,
                "invalid_credentials",
              ),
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

  const createUserClient = () => ({
    rpc: async (name: string) => {
      if (name !== "account_current_login_status") {
        throw new Error(`置き換えていないデータベースの関数を呼んだ: ${name}`);
      }
      return {
        data: fake.loginStatus
          ? {
              status: fake.loginStatus.status,
              account_kind: fake.loginStatus.accountKind,
            }
          : { status: null, account_kind: null },
        error: null,
        status: 200,
      };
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
