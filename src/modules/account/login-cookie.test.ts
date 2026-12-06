import { describe, expect, it } from "vitest";

import {
  AFTER_LOGIN_PATH,
  LOGIN_COOKIE_MAX_AGE_SECONDS,
  loginCookieOptions,
  needsRefresh,
  safeNextPath,
  sessionIdOf,
  withNextPath,
} from "./login-cookie";

// 形だけの JWT を作る(署名は確かめないため、中身を読む処理のテストに使う)。
function fakeJwt(claims: Record<string, unknown>): string {
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "ES256", typ: "JWT" })}.${encode(claims)}.signature`;
}

describe("loginCookieOptions", () => {
  it("Cookie は、スクリプトから読めず、SameSite=Lax で、400日のあいだ残る(AUTH-002、AUTH-033)", () => {
    expect(
      loginCookieOptions({ appEnv: "production", onVercel: true }),
    ).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: LOGIN_COOKIE_MAX_AGE_SECONDS,
    });
    expect(LOGIN_COOKIE_MAX_AGE_SECONDS).toBe(400 * 24 * 60 * 60);
  });

  it("Secure を外すのは、ローカルと CI だけ", () => {
    expect(
      loginCookieOptions({ appEnv: "development", onVercel: false }).secure,
    ).toBe(false);
    expect(
      loginCookieOptions({ appEnv: "development", onVercel: true }).secure,
    ).toBe(true);
    expect(
      loginCookieOptions({ appEnv: "staging", onVercel: true }).secure,
    ).toBe(true);
    expect(
      loginCookieOptions({ appEnv: undefined, onVercel: false }).secure,
    ).toBe(true);
  });
});

describe("sessionIdOf", () => {
  it("アクセストークンの session_id を返す", () => {
    expect(sessionIdOf(fakeJwt({ session_id: "abc" }))).toBe("abc");
  });

  it("session_id がないとき、読めないときは、null を返す", () => {
    expect(sessionIdOf(fakeJwt({ sub: "user" }))).toBeNull();
    expect(sessionIdOf(fakeJwt({ session_id: "" }))).toBeNull();
    expect(sessionIdOf("not-a-jwt")).toBeNull();
    expect(sessionIdOf("a.@@@.c")).toBeNull();
  });
});

describe("needsRefresh", () => {
  const now = new Date("2026-12-01T00:00:00Z");
  const seconds = (date: Date) => Math.floor(date.getTime() / 1000);

  it("期限まで1分より長ければ、更新しない", () => {
    const exp = seconds(now) + 61;
    expect(needsRefresh(fakeJwt({ exp }), now)).toBe(false);
  });

  it("期限まで1分以内か、期限を過ぎていれば、更新する", () => {
    expect(needsRefresh(fakeJwt({ exp: seconds(now) + 60 }), now)).toBe(true);
    expect(needsRefresh(fakeJwt({ exp: seconds(now) - 1 }), now)).toBe(true);
  });

  it("期限が読めなければ、更新する", () => {
    expect(needsRefresh(fakeJwt({}), now)).toBe(true);
    expect(needsRefresh("broken", now)).toBe(true);
  });
});

describe("safeNextPath", () => {
  it("このサイトの中のパスは、そのまま返す", () => {
    expect(safeNextPath("/account/orders")).toBe("/account/orders");
    expect(safeNextPath("/producer/orders/1?tab=messages")).toBe(
      "/producer/orders/1?tab=messages",
    );
  });

  it("ほかのサイトへ移るものは、注文の履歴にする(オープンリダイレクトを防ぐ)", () => {
    for (const value of [
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "/\t/evil.example",
      "/\n/evil.example",
      "evil.example",
      "",
      null,
      undefined,
    ]) {
      expect(safeNextPath(value)).toBe(AFTER_LOGIN_PATH);
    }
  });

  it("ログインのページ自身は、注文の履歴にする", () => {
    expect(safeNextPath("/login")).toBe(AFTER_LOGIN_PATH);
    expect(safeNextPath("/login?next=/account/orders")).toBe(AFTER_LOGIN_PATH);
  });
});

describe("withNextPath", () => {
  it("戻るページを、URL のクエリ next に付ける", () => {
    expect(withNextPath("/login", "/producer/orders/1?tab=messages")).toBe(
      "/login?next=%2Fproducer%2Forders%2F1%3Ftab%3Dmessages",
    );
  });

  it("戻るページがないときは、何も付けない", () => {
    expect(withNextPath("/login", "")).toBe("/login");
    expect(withNextPath("/second-factor", undefined)).toBe("/second-factor");
    expect(withNextPath("/second-factor", null)).toBe("/second-factor");
  });
});
