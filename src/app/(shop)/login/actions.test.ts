import { beforeEach, describe, expect, it, vi } from "vitest";

// 入口は、入力を確かめ、モジュールを呼ぶだけである(SYS-050)。ログインの処理は、モジュールの単体テストで確かめる。
// ここでは、モジュールと Next.js の Cookie を置き換え、入口の決まりを確かめる。

const mocks = vi.hoisted(() => ({
  isHumanRequest: vi.fn(),
  logIn: vi.fn(),
  logOut: vi.fn(),
  cookies: new Map<string, { value: string; options: unknown }>(),
  forwardedFor: "203.0.113.7",
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const cookie = mocks.cookies.get(name);
      return cookie ? { name, value: cookie.value } : undefined;
    },
    set: (name: string, value: string, options: unknown) => {
      mocks.cookies.set(name, { value, options });
    },
    delete: ({ name }: { name: string }) => {
      mocks.cookies.delete(name);
    },
  }),
  headers: async () => new Headers({ "x-forwarded-for": mocks.forwardedFor }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/lib/bot-check", () => ({
  isHumanRequest: mocks.isHumanRequest,
}));
vi.mock("@/modules/account", async () => {
  const cookie = await vi.importActual<
    typeof import("@/modules/account/login-cookie")
  >("@/modules/account/login-cookie");
  const registration = await vi.importActual<
    typeof import("@/modules/account/registration")
  >("@/modules/account/registration");
  const throttle = await vi.importActual<
    typeof import("@/modules/account/login-throttle")
  >("@/modules/account/login-throttle");
  return {
    LOGIN_COOKIE: cookie.LOGIN_COOKIE,
    RESET_MARKER_COOKIE: throttle.RESET_MARKER_COOKIE,
    safeNextPath: cookie.safeNextPath,
    normalizeEmail: registration.normalizeEmail,
    currentLoginCookieOptions: () =>
      cookie.loginCookieOptions({ appEnv: "production", onVercel: true }),
    logIn: mocks.logIn,
    logOut: mocks.logOut,
  };
});

import { submitLogin } from "./actions";
import { initialLoginFormState } from "./state";

function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    formData.set(name, value);
  }
  return formData;
}

const tokens = { accessToken: "new-access", refreshToken: "new-refresh" };

beforeEach(() => {
  mocks.isHumanRequest.mockReset();
  mocks.isHumanRequest.mockResolvedValue(true);
  mocks.logIn.mockReset();
  mocks.logOut.mockReset();
  mocks.cookies.clear();
});

describe("submitLogin", () => {
  it("人のブラウザからの送信と確かめられないときは、ログインを試さない(AUTH-042、AUTH-044)", async () => {
    mocks.isHumanRequest.mockResolvedValue(false);

    const state = await submitLogin(
      initialLoginFormState,
      form({ email: "user@example.com", password: "password" }),
    );

    expect(state).toEqual({ status: "rejected", email: "user@example.com" });
    expect(mocks.logIn).not.toHaveBeenCalled();
  });

  it("メールアドレスかパスワードが空のときは、ログインを試さない", async () => {
    const state = await submitLogin(
      initialLoginFormState,
      form({ email: " ", password: "password" }),
    );

    expect(state).toEqual({ status: "invalid", email: " " });
    expect(mocks.logIn).not.toHaveBeenCalled();
  });

  it.each(["failed", "rate_limited", "locked"] as const)(
    "ログインできなかったとき(%s)は、Cookie を置かず、入れられたメールアドレスを返す",
    async (status) => {
      mocks.logIn.mockResolvedValue({ status });

      const state = await submitLogin(
        initialLoginFormState,
        form({ email: " User@Example.com ", password: "password" }),
      );

      expect(state).toEqual({ status, email: " User@Example.com " });
      expect(mocks.cookies.size).toBe(0);
    },
  );

  it("ログインできたら、メールアドレスをそろえて渡し、Cookie を置いて、戻るページへ移る(AUTH-002)", async () => {
    mocks.logIn.mockResolvedValue({
      status: "logged_in",
      tokens,
      resetMarkerUsed: true,
    });

    await expect(
      submitLogin(
        initialLoginFormState,
        form({
          email: " User@Example.com ",
          password: "password",
          next: "/account/orders?page=2",
        }),
      ),
    ).rejects.toThrow("redirect:/account/orders?page=2");

    expect(mocks.logIn).toHaveBeenCalledWith(
      { email: "user@example.com", password: "password", resetMarker: null },
      "203.0.113.7",
    );
    const options = {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: 400 * 24 * 60 * 60,
    };
    expect(Object.fromEntries(mocks.cookies)).toEqual({
      login_access_token: { value: "new-access", options },
      login_refresh_token: { value: "new-refresh", options },
    });
    expect(mocks.logOut).not.toHaveBeenCalled();
  });

  it("再設定のあとの印があれば渡し、ログインできたら印の Cookie を消す(AUTH-027)", async () => {
    mocks.cookies.set("password_reset_marker", {
      value: "marker",
      options: {},
    });
    mocks.logIn.mockResolvedValue({
      status: "logged_in",
      tokens,
      resetMarkerUsed: true,
    });

    await expect(
      submitLogin(
        initialLoginFormState,
        form({ email: "user@example.com", password: "password" }),
      ),
    ).rejects.toThrow("redirect:/account/orders");

    expect(mocks.logIn).toHaveBeenCalledWith(
      {
        email: "user@example.com",
        password: "password",
        resetMarker: "marker",
      },
      "203.0.113.7",
    );
    expect(mocks.cookies.has("password_reset_marker")).toBe(false);
  });

  it("ほかのサイトへ移る戻り先は、受け付けず、注文の履歴へ移る", async () => {
    mocks.logIn.mockResolvedValue({
      status: "logged_in",
      tokens,
      resetMarkerUsed: true,
    });

    await expect(
      submitLogin(
        initialLoginFormState,
        form({
          email: "user@example.com",
          password: "password",
          next: "//evil.example",
        }),
      ),
    ).rejects.toThrow("redirect:/account/orders");
  });

  it("この画面で前にログインしていたときは、前のログインの状態を終わらせてから置き換える", async () => {
    mocks.cookies.set("login_access_token", {
      value: "old-access",
      options: {},
    });
    mocks.logIn.mockResolvedValue({
      status: "logged_in",
      tokens,
      resetMarkerUsed: true,
    });

    await expect(
      submitLogin(
        initialLoginFormState,
        form({ email: "user@example.com", password: "password" }),
      ),
    ).rejects.toThrow("redirect:/account/orders");

    expect(mocks.logOut).toHaveBeenCalledWith("old-access", "203.0.113.7");
    expect(mocks.cookies.get("login_access_token")?.value).toBe("new-access");
  });
});
