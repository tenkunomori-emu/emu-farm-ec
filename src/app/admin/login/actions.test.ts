import { beforeEach, describe, expect, it, vi } from "vitest";

// 入口は、入力を確かめ、モジュールを呼ぶだけである(SYS-050)。ログインの処理は、モジュールの単体テストで確かめる。
// ここでは、モジュールと Next.js の Cookie を置き換え、管理者の入口の決まりを確かめる。

const mocks = vi.hoisted(() => ({
  isHumanRequest: vi.fn(),
  logIn: vi.fn(),
  logOut: vi.fn(),
  sendNotification: vi.fn(),
  cookies: new Map<string, { value: string; options: unknown }>(),
  deleted: [] as { name: string; path?: string }[],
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
    delete: (cookie: { name: string; path?: string }) => {
      mocks.deleted.push(cookie);
      mocks.cookies.delete(cookie.name);
    },
  }),
  headers: async () => new Headers({ "x-forwarded-for": mocks.forwardedFor }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({
  // 応答のあとに行う処理は、すぐに行う。
  after: (task: () => Promise<void>) => {
    void task();
  },
}));
vi.mock("@/modules/notification", () => ({
  sendNotification: mocks.sendNotification,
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
    ...cookie,
    RESET_MARKER_COOKIE: throttle.RESET_MARKER_COOKIE,
    normalizeEmail: registration.normalizeEmail,
    currentLoginCookieOptions: () =>
      cookie.loginCookieOptions({ appEnv: "production", onVercel: true }),
    logIn: mocks.logIn,
    logOut: mocks.logOut,
  };
});

import { submitAdminLogin } from "./actions";
import { initialAdminLoginFormState } from "./state";

// scripted は、画面のスクリプトが動いてから送られたフォームの印である(src/components/move-after-login.tsx)。
function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [name, value] of Object.entries({ scripted: "1", ...fields })) {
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
  mocks.sendNotification.mockReset();
  mocks.cookies.clear();
  mocks.deleted.length = 0;
});

describe("submitAdminLogin", () => {
  it("人のブラウザからの送信と確かめられないときは、ログインを試さない(AUTH-042、AUTH-044)", async () => {
    mocks.isHumanRequest.mockResolvedValue(false);

    const state = await submitAdminLogin(
      initialAdminLoginFormState,
      form({ email: "admin@example.com", password: "password" }),
    );

    expect(state).toEqual({ status: "rejected", email: "admin@example.com" });
    expect(mocks.logIn).not.toHaveBeenCalled();
  });

  it("メールアドレスかパスワードが空のときは、ログインを試さない", async () => {
    const state = await submitAdminLogin(
      initialAdminLoginFormState,
      form({ email: "admin@example.com", password: "" }),
    );

    expect(state).toEqual({ status: "invalid", email: "admin@example.com" });
    expect(mocks.logIn).not.toHaveBeenCalled();
  });

  it.each(["failed", "rate_limited", "locked"] as const)(
    "ログインできなかったとき(%s)は、Cookie を置かず、入れられたメールアドレスを返す",
    async (status) => {
      mocks.logIn.mockResolvedValue({ status });

      const state = await submitAdminLogin(
        initialAdminLoginFormState,
        form({ email: " Admin@Example.com ", password: "password" }),
      );

      expect(state).toEqual({ status, email: " Admin@Example.com " });
      expect(mocks.cookies.size).toBe(0);
    },
  );

  it("管理者の入口としてログインし、Cookie を置いて、2段階認証の確認へ移る(AUTH-008、AUTH-023)", async () => {
    mocks.logIn.mockResolvedValue({
      status: "logged_in",
      tokens,
      resetMarkerUsed: true,
      secondFactor: "verify",
    });

    await expect(
      submitAdminLogin(
        initialAdminLoginFormState,
        form({
          email: " Admin@Example.com ",
          password: "password",
          // 管理者の入口は、戻るページを受け取らない
          next: "/account/orders",
        }),
      ),
    ).resolves.toEqual({
      status: "logged_in",
      to: "/second-factor",
    });

    expect(mocks.logIn).toHaveBeenCalledWith(
      { email: "admin@example.com", password: "password", resetMarker: null },
      "203.0.113.7",
      "admin",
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

  it.each([
    [false, []],
    [true, [{ name: "password_reset_marker", path: "/admin/login" }]],
  ] as const)(
    "再設定のあとの印があれば渡し、モジュールが印を使えなくしたとき(%s)だけ、管理者の入口のパスの印の Cookie を消す(AUTH-027)",
    async (resetMarkerUsed, deleted) => {
      mocks.cookies.set("password_reset_marker", {
        value: "marker",
        options: {},
      });
      mocks.logIn.mockResolvedValue({
        status: "logged_in",
        tokens,
        resetMarkerUsed,
        secondFactor: "verify",
      });

      await expect(
        submitAdminLogin(
          initialAdminLoginFormState,
          form({ email: "admin@example.com", password: "password" }),
        ),
      ).resolves.toEqual({
        status: "logged_in",
        to: "/second-factor",
      });

      expect(mocks.logIn).toHaveBeenCalledWith(
        {
          email: "admin@example.com",
          password: "password",
          resetMarker: "marker",
        },
        "203.0.113.7",
        "admin",
      );
      expect(mocks.deleted).toEqual(deleted);
    },
  );

  it("手段のない管理者には、手段を登録するためのリンクのメールを、応答のあとに送る(FR-248)", async () => {
    mocks.logIn.mockResolvedValue({
      status: "logged_in",
      tokens,
      resetMarkerUsed: false,
      secondFactor: "enroll",
      enrollmentLink: { status: "sent", notificationId: "notification-1" },
    });

    await expect(
      submitAdminLogin(
        initialAdminLoginFormState,
        form({ email: "admin@example.com", password: "password" }),
      ),
    ).resolves.toEqual({
      status: "logged_in",
      to: "/second-factor",
    });
    expect(mocks.sendNotification).toHaveBeenCalledWith("notification-1");
  });

  it("手段を登録するためのリンクを記録できなかったときは、2段階認証の確認に、その旨を示す", async () => {
    mocks.logIn.mockResolvedValue({
      status: "logged_in",
      tokens,
      resetMarkerUsed: false,
      secondFactor: "enroll",
      enrollmentLink: { status: "failed" },
    });

    await expect(
      submitAdminLogin(
        initialAdminLoginFormState,
        form({ email: "admin@example.com", password: "password" }),
      ),
    ).resolves.toEqual({
      status: "logged_in",
      to: "/second-factor?link=failed",
    });
    expect(mocks.sendNotification).not.toHaveBeenCalled();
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
      secondFactor: "verify",
    });

    await expect(
      submitAdminLogin(
        initialAdminLoginFormState,
        form({ email: "admin@example.com", password: "password" }),
      ),
    ).resolves.toEqual({
      status: "logged_in",
      to: "/second-factor",
    });

    expect(mocks.logOut).toHaveBeenCalledWith("old-access", "203.0.113.7");
    expect(mocks.cookies.get("login_access_token")?.value).toBe("new-access");
  });
});

describe("submitAdminLogin(画面のスクリプトが動く前に送られたとき)", () => {
  it("移り先を返さず、redirect() で移す(Issue #284)", async () => {
    mocks.logIn.mockResolvedValue({
      status: "logged_in",
      tokens,
      resetMarkerUsed: true,
      secondFactor: "verify",
    });

    await expect(
      submitAdminLogin(
        initialAdminLoginFormState,
        form({
          scripted: "",
          email: "admin@example.com",
          password: "password",
        }),
      ),
    ).rejects.toThrow("redirect:/second-factor");
    expect(mocks.cookies.get("login_access_token")?.value).toBe("new-access");
  });
});
