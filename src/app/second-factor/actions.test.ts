import { beforeEach, describe, expect, it, vi } from "vitest";

// 入口は、入力を確かめ、モジュールを呼ぶだけである(SYS-050)。2段階目の処理は、モジュールの結合テスト
// (tests/integration/second-factor.test.ts)で確かめる。ここでは、モジュールと Next.js の Cookie を置き換え、
// 2段階認証の確認(SCR-025)の入口の決まりを確かめる。

const mocks = vi.hoisted(() => ({
  isHumanRequest: vi.fn(),
  verifySecondFactor: vi.fn(),
  logOut: vi.fn(),
  sendNotification: vi.fn(),
  getCurrentLoginStatus: vi.fn(),
  cookies: new Map<string, { value: string; options: unknown }>(),
  deleted: [] as { name: string; path?: string }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({
  // 応答のあとに行う処理は、すぐに行う。
  after: (task: () => Promise<void>) => {
    void task();
  },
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
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/lib/bot-check", () => ({
  isHumanRequest: mocks.isHumanRequest,
}));
vi.mock("@/lib/current-login", () => ({
  getCurrentLoginStatus: mocks.getCurrentLoginStatus,
}));
vi.mock("@/modules/notification", () => ({
  sendNotification: mocks.sendNotification,
}));
vi.mock("@/modules/account", async () => {
  const cookie = await vi.importActual<
    typeof import("@/modules/account/login-cookie")
  >("@/modules/account/login-cookie");
  const throttle = await vi.importActual<
    typeof import("@/modules/account/login-throttle")
  >("@/modules/account/login-throttle");
  return {
    ...cookie,
    RESET_MARKER_COOKIE: throttle.RESET_MARKER_COOKIE,
    currentLoginCookieOptions: () =>
      cookie.loginCookieOptions({ appEnv: "production", onVercel: true }),
    verifySecondFactor: mocks.verifySecondFactor,
    logOut: mocks.logOut,
  };
});

import { submitPendingLogout, submitSecondFactorCode } from "./actions";
import { initialSecondFactorCodeFormState } from "./state";

// scripted は、画面のスクリプトが動いてから送られたフォームの印である(src/components/move-after-login.tsx)。
function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [name, value] of Object.entries({ scripted: "1", ...fields })) {
    formData.set(name, value);
  }
  return formData;
}

const newTokens = { accessToken: "aal2-access", refreshToken: "aal2-refresh" };

beforeEach(() => {
  mocks.isHumanRequest.mockReset();
  mocks.isHumanRequest.mockResolvedValue(true);
  mocks.verifySecondFactor.mockReset();
  mocks.logOut.mockReset();
  mocks.sendNotification.mockReset();
  mocks.getCurrentLoginStatus.mockReset();
  mocks.cookies.clear();
  mocks.cookies.set("login_access_token", { value: "access", options: {} });
  mocks.cookies.set("login_refresh_token", { value: "refresh", options: {} });
  mocks.deleted.length = 0;
});

describe("submitSecondFactorCode", () => {
  it("人のブラウザからの送信と確かめられないときは、コードを確かめない(AUTH-042、AUTH-044)", async () => {
    mocks.isHumanRequest.mockResolvedValue(false);

    expect(
      await submitSecondFactorCode(
        initialSecondFactorCodeFormState,
        form({ code: "123456" }),
      ),
    ).toEqual({ status: "rejected" });
    expect(mocks.verifySecondFactor).not.toHaveBeenCalled();
  });

  it("ログインの状態の Cookie がないときは、ログインのページへ移す", async () => {
    mocks.cookies.clear();

    await expect(
      submitSecondFactorCode(
        initialSecondFactorCodeFormState,
        form({ code: "123456" }),
      ),
    ).rejects.toThrow("redirect:/login");
  });

  it("コードの空白を除いて渡し、合ったら、新しいトークンを置き、印の Cookie を両方の入口のパスで消し、知らせを送って、管理者の画面へ移る(AUTH-027、FR-228)", async () => {
    mocks.verifySecondFactor.mockResolvedValue({
      status: "verified",
      tokens: newTokens,
      accountKind: "admin",
      notificationIds: ["notification-1"],
      resetMarkerUsed: true,
    });

    await expect(
      submitSecondFactorCode(
        initialSecondFactorCodeFormState,
        form({ code: "123 456", next: "" }),
      ),
    ).resolves.toEqual({ status: "verified", to: "/admin" });

    expect(mocks.verifySecondFactor).toHaveBeenCalledWith(
      { accessToken: "access", refreshToken: "refresh" },
      "123456",
      "203.0.113.7",
    );
    expect(mocks.cookies.get("login_access_token")?.value).toBe("aal2-access");
    expect(mocks.cookies.get("login_refresh_token")?.value).toBe(
      "aal2-refresh",
    );
    expect(mocks.deleted).toEqual([
      { name: "password_reset_marker", path: "/login" },
      { name: "password_reset_marker", path: "/admin/login" },
    ]);
    expect(mocks.sendNotification).toHaveBeenCalledWith("notification-1");
  });

  it("会員は、2段階目を終えたら、戻るページへ移る", async () => {
    mocks.verifySecondFactor.mockResolvedValue({
      status: "verified",
      tokens: newTokens,
      accountKind: "member",
      notificationIds: [],
      resetMarkerUsed: true,
    });

    await expect(
      submitSecondFactorCode(
        initialSecondFactorCodeFormState,
        form({ code: "123456", next: "/account/orders?page=2" }),
      ),
    ).resolves.toEqual({
      status: "verified",
      to: "/account/orders?page=2",
    });
  });

  it.each(["invalid_code", "locked", "rate_limited"] as const)(
    "コードを受け付けなかったとき(%s)は、Cookie を変えずに、その状態を返す",
    async (status) => {
      mocks.verifySecondFactor.mockResolvedValue({ status });

      expect(
        await submitSecondFactorCode(
          initialSecondFactorCodeFormState,
          form({ code: "123456" }),
        ),
      ).toEqual({ status });
      expect(mocks.cookies.get("login_access_token")?.value).toBe("access");
    },
  );

  it("データベースで2段階目を終えられなかったときは、failed を返す", async () => {
    mocks.verifySecondFactor.mockResolvedValue({ status: "rejected" });

    expect(
      await submitSecondFactorCode(
        initialSecondFactorCodeFormState,
        form({ code: "123456" }),
      ),
    ).toEqual({ status: "failed" });
  });

  it.each(["not_pending", "no_factor"] as const)(
    "ログインの途中でない、または、手段がないとき(%s)は、行き先をページに決めさせる",
    async (status) => {
      mocks.verifySecondFactor.mockResolvedValue({ status });

      await expect(
        submitSecondFactorCode(
          initialSecondFactorCodeFormState,
          form({ code: "123456" }),
        ),
      ).rejects.toThrow(/^redirect:\/second-factor$/);
    },
  );

  it.each(["not_pending", "no_factor"] as const)(
    "ログインの途中でない、または、手段がないとき(%s)も、戻るページを引き継ぐ(AUTH-046)",
    async (status) => {
      mocks.verifySecondFactor.mockResolvedValue({ status });

      await expect(
        submitSecondFactorCode(
          initialSecondFactorCodeFormState,
          form({ code: "123456", next: "/producer" }),
        ),
      ).rejects.toThrow(/^redirect:\/second-factor\?next=%2Fproducer$/);
    },
  );

  it("ログインの状態の Cookie がないときは、戻るページを引き継いで、会員の入口へ移す(AUTH-046)", async () => {
    mocks.cookies.clear();

    await expect(
      submitSecondFactorCode(
        initialSecondFactorCodeFormState,
        form({ code: "123456", next: "/producer" }),
      ),
    ).rejects.toThrow(/^redirect:\/login\?next=%2Fproducer$/);
    expect(mocks.verifySecondFactor).not.toHaveBeenCalled();
  });

  it("ログインの状態の Cookie がなく、戻るページもないときは、何も付けずに、会員の入口へ移す", async () => {
    mocks.cookies.clear();

    await expect(
      submitSecondFactorCode(
        initialSecondFactorCodeFormState,
        form({ code: "123456" }),
      ),
    ).rejects.toThrow(/^redirect:\/login$/);
  });
});

describe("submitPendingLogout", () => {
  it.each([
    ["admin", "/admin/login"],
    ["member", "/login"],
  ] as const)(
    "ログインの途中の人(%s)をログアウトし、その人の入口へ移す",
    async (accountKind, path) => {
      mocks.getCurrentLoginStatus.mockResolvedValue({
        status: "second_factor_required",
        accountKind,
      });

      await expect(submitPendingLogout()).rejects.toThrow(`redirect:${path}`);
      expect(mocks.logOut).toHaveBeenCalledWith("access", "203.0.113.7");
      expect(mocks.cookies.has("login_access_token")).toBe(false);
      expect(mocks.cookies.has("login_refresh_token")).toBe(false);
    },
  );
});

describe("submitSecondFactorCode(画面のスクリプトが動く前に送られたとき)", () => {
  it("移り先を返さず、redirect() で移す(Issue #284)", async () => {
    mocks.verifySecondFactor.mockResolvedValue({
      status: "verified",
      tokens: newTokens,
      accountKind: "member",
      notificationIds: [],
      resetMarkerUsed: true,
    });

    await expect(
      submitSecondFactorCode(
        initialSecondFactorCodeFormState,
        form({ scripted: "", code: "123456", next: "/account/orders?page=2" }),
      ),
    ).rejects.toThrow("redirect:/account/orders?page=2");
    expect(mocks.cookies.get("login_access_token")?.value).toBe("aal2-access");
  });
});
