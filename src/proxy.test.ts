import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// proxy は、ログインの状態のアクセストークンを更新し、Cookie を書き換えるだけである(AUTH-002、AUTH-033、AUTH-047)。
// 更新の関数(refreshLogin)は置き換え、proxy の分岐と Cookie の扱いを確かめる。更新の関数は src/modules/account/login.test.ts と src/modules/account/login-refresh.test.ts で、
// 期限を読む関数(needsRefresh)と Cookie の設定(loginCookieOptions)は src/modules/account/login-cookie.test.ts で確かめている。

const mocks = vi.hoisted(() => ({
  refreshLogin: vi.fn(),
}));

vi.mock("@/modules/account", async () => {
  const cookie = await vi.importActual<
    typeof import("@/modules/account/login-cookie")
  >("@/modules/account/login-cookie");
  return {
    LOGIN_COOKIE: cookie.LOGIN_COOKIE,
    needsRefresh: cookie.needsRefresh,
    // 本番と同じ設定(Secure を付ける)。
    currentLoginCookieOptions: () =>
      cookie.loginCookieOptions({ appEnv: "production", onVercel: true }),
    refreshLogin: mocks.refreshLogin,
  };
});

import {
  LOGIN_COOKIE,
  LOGIN_COOKIE_MAX_AGE_SECONDS,
} from "@/modules/account/login-cookie";

import { proxy } from "./proxy";

const now = new Date("2026-12-01T00:00:00Z");
const nowSeconds = Math.floor(now.getTime() / 1000);

function fakeJwt(claims: Record<string, unknown>): string {
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "ES256", typ: "JWT" })}.${encode(claims)}.signature`;
}

function request(cookies: {
  accessToken?: string;
  refreshToken?: string;
}): NextRequest {
  const pairs: string[] = [];
  if (cookies.accessToken !== undefined) {
    pairs.push(`${LOGIN_COOKIE.accessToken}=${cookies.accessToken}`);
  }
  if (cookies.refreshToken !== undefined) {
    pairs.push(`${LOGIN_COOKIE.refreshToken}=${cookies.refreshToken}`);
  }
  const headers = new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" });
  if (pairs.length > 0) {
    headers.set("cookie", pairs.join("; "));
  }
  return new NextRequest("http://localhost/account/orders", { headers });
}

// proxy が、あとに続くページと Server Actions に渡す求めの Cookie。
// NextResponse.next({ request }) は、書き換えた求めのヘッダーを、x-middleware-request-cookie で渡す。
// 求めを書き換えていないときは、このヘッダーは付かない。
function forwardedCookieHeader(response: Response): string | null {
  return response.headers.get("x-middleware-request-cookie");
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe("proxy(ログインの状態の更新)", () => {
  it("リフレッシュトークンの Cookie がないときは、更新を呼ばず、Cookie を変えない", async () => {
    const response = await proxy(
      request({ accessToken: fakeJwt({ exp: nowSeconds - 1 }) }),
    );

    expect(mocks.refreshLogin).not.toHaveBeenCalled();
    expect(response.cookies.getAll()).toEqual([]);
    expect(forwardedCookieHeader(response)).toBeNull();
  });

  it("アクセストークンの期限が十分に残っているときは、更新を呼ばず、Cookie を変えない", async () => {
    const response = await proxy(
      request({
        accessToken: fakeJwt({ exp: nowSeconds + 61 }),
        refreshToken: "refresh-1",
      }),
    );

    expect(mocks.refreshLogin).not.toHaveBeenCalled();
    expect(response.cookies.getAll()).toEqual([]);
    expect(forwardedCookieHeader(response)).toBeNull();
  });

  it.each([
    ["アクセストークンがない", undefined],
    ["期限まで1分以内", fakeJwt({ exp: nowSeconds + 60 })],
    ["期限を過ぎた", fakeJwt({ exp: nowSeconds - 1 })],
  ])(
    "%s ときは、リフレッシュトークンと求めの送り元の IP アドレスで、更新を呼ぶ",
    async (_name, accessToken) => {
      mocks.refreshLogin.mockResolvedValue({ status: "unavailable" });

      await proxy(request({ accessToken, refreshToken: "refresh-1" }));

      expect(mocks.refreshLogin).toHaveBeenCalledTimes(1);
      expect(mocks.refreshLogin).toHaveBeenCalledWith(
        "refresh-1",
        "203.0.113.7",
      );
    },
  );

  it("更新できたときは、求めと応答の Cookie を新しいトークンに書き換え、応答の Cookie の期限を延ばす(AUTH-002、AUTH-033)", async () => {
    const newAccessToken = fakeJwt({ exp: nowSeconds + 3600 });
    mocks.refreshLogin.mockResolvedValue({
      status: "refreshed",
      tokens: { accessToken: newAccessToken, refreshToken: "refresh-2" },
    });

    const response = await proxy(
      request({
        accessToken: fakeJwt({ exp: nowSeconds - 1 }),
        refreshToken: "refresh-1",
      }),
    );

    const options = {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: LOGIN_COOKIE_MAX_AGE_SECONDS,
      // Next.js が、maxAge から求めて付ける。今から400日あとである。
      expires: new Date(now.getTime() + LOGIN_COOKIE_MAX_AGE_SECONDS * 1000),
    };
    expect(response.cookies.get(LOGIN_COOKIE.accessToken)).toEqual({
      name: LOGIN_COOKIE.accessToken,
      value: newAccessToken,
      ...options,
    });
    expect(response.cookies.get(LOGIN_COOKIE.refreshToken)).toEqual({
      name: LOGIN_COOKIE.refreshToken,
      value: "refresh-2",
      ...options,
    });
    // ページと Server Actions は、同じ求めの中で、新しいトークンを読む。
    expect(forwardedCookieHeader(response)).toBe(
      `${LOGIN_COOKIE.accessToken}=${newAccessToken}; ${LOGIN_COOKIE.refreshToken}=refresh-2`,
    );
  });

  it("リフレッシュトークンが使えないときは、求めと応答の両方から、ログインの Cookie を消す", async () => {
    mocks.refreshLogin.mockResolvedValue({ status: "invalid" });

    const response = await proxy(
      request({
        accessToken: fakeJwt({ exp: nowSeconds - 1 }),
        refreshToken: "refresh-1",
      }),
    );

    // ブラウザの Cookie は、値を空にし、期限を過去にして消す。
    for (const name of [LOGIN_COOKIE.accessToken, LOGIN_COOKIE.refreshToken]) {
      expect(response.cookies.get(name)).toMatchObject({
        name,
        value: "",
        path: "/",
        expires: new Date(0),
      });
    }
    // ページと Server Actions は、古い Cookie を読まない。
    expect(forwardedCookieHeader(response)).toBe("");
  });

  it("使えないと答えた場合のほかで更新できなかったとき(更新の結果が unavailable)は、Cookie を消さず、変えない(AUTH-047)", async () => {
    mocks.refreshLogin.mockResolvedValue({ status: "unavailable" });

    const response = await proxy(
      request({
        accessToken: fakeJwt({ exp: nowSeconds - 1 }),
        refreshToken: "refresh-1",
      }),
    );

    expect(response.cookies.getAll()).toEqual([]);
    expect(forwardedCookieHeader(response)).toBeNull();
  });
});
