import { beforeEach, describe, expect, it, vi } from "vitest";

// 管理者の画面(SCR-046)と、2段階認証の確認(SCR-025)の行き先の決まりを確かめる(AUTH-008、AUTH-013、AUTH-023)。
// 管理者のログインの状態をデータベースで確かめる処理は、モジュールとデータベースのテストで確かめる。

const mocks = vi.hoisted(() => ({
  accessToken: undefined as string | undefined,
  getLoginStatus: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "login_access_token" && mocks.accessToken
        ? { name, value: mocks.accessToken }
        : undefined,
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/modules/account", async () => {
  const cookie = await vi.importActual<
    typeof import("@/modules/account/login-cookie")
  >("@/modules/account/login-cookie");
  return {
    ADMIN_HOME_PATH: cookie.ADMIN_HOME_PATH,
    ADMIN_LOGIN_PATH: cookie.ADMIN_LOGIN_PATH,
    ADMIN_SECOND_FACTOR_PATH: cookie.ADMIN_SECOND_FACTOR_PATH,
    LOGIN_COOKIE: cookie.LOGIN_COOKIE,
    getLoginStatus: mocks.getLoginStatus,
  };
});

import { requirePendingAdmin, requireSignedInAdmin } from "./current-admin";

function admin(status: "signed_in" | "second_factor_required") {
  return { status, accountKind: "admin" };
}

beforeEach(() => {
  mocks.accessToken = "access";
  mocks.getLoginStatus.mockReset();
});

describe("requireSignedInAdmin", () => {
  it("2段階目を終えた管理者だけを通す", async () => {
    mocks.getLoginStatus.mockResolvedValue(admin("signed_in"));

    await expect(requireSignedInAdmin()).resolves.toBeUndefined();
    expect(mocks.getLoginStatus).toHaveBeenCalledWith("access");
  });

  it("ログインの途中の管理者は、2段階認証の確認へ移す", async () => {
    mocks.getLoginStatus.mockResolvedValue(admin("second_factor_required"));

    await expect(requireSignedInAdmin()).rejects.toThrow(
      "redirect:/admin/second-factor",
    );
  });

  it("管理者のログインの状態でない人(会員を含む)は、管理者の入口へ移す", async () => {
    mocks.getLoginStatus.mockResolvedValue(null);

    await expect(requireSignedInAdmin()).rejects.toThrow(
      "redirect:/admin/login",
    );
  });

  it("ログインを終えた会員は、管理者の入口へ移す(AUTH-008)", async () => {
    mocks.getLoginStatus.mockResolvedValue({
      status: "signed_in",
      accountKind: "member",
    });

    await expect(requireSignedInAdmin()).rejects.toThrow(
      "redirect:/admin/login",
    );
  });

  it("ログインしていない人は、データベースに問い合わせず、管理者の入口へ移す", async () => {
    mocks.accessToken = undefined;

    await expect(requireSignedInAdmin()).rejects.toThrow(
      "redirect:/admin/login",
    );
    expect(mocks.getLoginStatus).not.toHaveBeenCalled();
  });
});

describe("requirePendingAdmin", () => {
  it("ログインの途中の管理者だけを通す", async () => {
    mocks.getLoginStatus.mockResolvedValue(admin("second_factor_required"));

    await expect(requirePendingAdmin()).resolves.toBeUndefined();
  });

  it("2段階目を終えた管理者は、管理者の画面へ移す", async () => {
    mocks.getLoginStatus.mockResolvedValue(admin("signed_in"));

    await expect(requirePendingAdmin()).rejects.toThrow(/^redirect:\/admin$/);
  });

  it("管理者のログインの状態でない人は、管理者の入口へ移す", async () => {
    mocks.getLoginStatus.mockResolvedValue(null);

    await expect(requirePendingAdmin()).rejects.toThrow(
      "redirect:/admin/login",
    );
  });
});
