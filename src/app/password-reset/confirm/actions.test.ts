import { beforeEach, describe, expect, it, vi } from "vitest";

// 入口は、入力を確かめ、モジュールを呼ぶだけである(SYS-050)。再設定の処理は、モジュールの単体テストで確かめる。
// ここでは、モジュールと Next.js の Cookie を置き換え、入口の決まりを確かめる。

const mocks = vi.hoisted(() => ({
  resetPassword: vi.fn(),
  cookies: new Map<string, { value: string; options: unknown }>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    set: (name: string, value: string, options: unknown) => {
      mocks.cookies.set(name, { value, options });
    },
  }),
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
    checkPassword: registration.checkPassword,
    currentLoginCookieOptions: () =>
      cookie.loginCookieOptions({ appEnv: "production", onVercel: true }),
    RESET_MARKER_COOKIE: throttle.RESET_MARKER_COOKIE,
    RESET_MARKER_MAX_AGE_SECONDS: throttle.RESET_MARKER_MAX_AGE_SECONDS,
    resetPassword: mocks.resetPassword,
  };
});

import { submitNewPassword } from "./actions";
import { initialNewPasswordFormState } from "./state";

function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    formData.set(name, value);
  }
  return formData;
}

beforeEach(() => {
  mocks.resetPassword.mockReset();
  mocks.cookies.clear();
});

describe("submitNewPassword", () => {
  it("パスワードが短いときは、リンクを使わない", async () => {
    const state = await submitNewPassword(
      initialNewPasswordFormState,
      form({ token: "token", password: "short" }),
    );

    expect(state).toEqual({ status: "invalid", error: "password_too_short" });
    expect(mocks.resetPassword).not.toHaveBeenCalled();
  });

  it.each(["used", "expired", "not_found"] as const)(
    "リンクを使えなかったとき(%s)は、印を渡さない",
    async (status) => {
      mocks.resetPassword.mockResolvedValue({ status });

      const state = await submitNewPassword(
        initialNewPasswordFormState,
        form({ token: "token", password: "new-staple-battery" }),
      );

      expect(state).toEqual({ status });
      expect(mocks.cookies.size).toBe(0);
    },
  );

  it("再設定できたら、ログインの入口にだけ送る、1時間の印の Cookie を置く(AUTH-027)", async () => {
    mocks.resetPassword.mockResolvedValue({ status: "reset", marker: "m" });

    const state = await submitNewPassword(
      initialNewPasswordFormState,
      form({ token: "token", password: "new-staple-battery" }),
    );

    expect(state).toEqual({ status: "reset" });
    expect(mocks.resetPassword).toHaveBeenCalledWith(
      "token",
      "new-staple-battery",
    );
    expect(Object.fromEntries(mocks.cookies)).toEqual({
      password_reset_marker: {
        value: "m",
        options: {
          httpOnly: true,
          secure: true,
          sameSite: "lax",
          path: "/login",
          maxAge: 60 * 60,
        },
      },
    });
  });
});
