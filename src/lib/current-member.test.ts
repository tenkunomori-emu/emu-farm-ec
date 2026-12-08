import { beforeEach, describe, expect, it, vi } from "vitest";

// ログインが要る会員のページの行き先の決まりを確かめる(基本設計書の AUTH-013、AUTH-023、AUTH-046)。
// ログインの状態をデータベースで確かめる処理は、モジュールとデータベースのテストで確かめる。

const mocks = vi.hoisted(() => ({
  accessToken: undefined as string | undefined,
  getCurrentMemberId: vi.fn(),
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
    ...cookie,
    getCurrentMemberId: mocks.getCurrentMemberId,
    getLoginStatus: mocks.getLoginStatus,
  };
});

import {
  getLoggedInMember,
  requireLoggedInMember,
  requireLoggedInMemberId,
} from "./current-member";

beforeEach(() => {
  mocks.accessToken = "access";
  mocks.getCurrentMemberId.mockReset();
  mocks.getCurrentMemberId.mockResolvedValue(null);
  mocks.getLoginStatus.mockReset();
});

describe("requireLoggedInMemberId", () => {
  it("ログインを終えた会員には、会員の id を返す", async () => {
    mocks.getCurrentMemberId.mockResolvedValue("member-1");

    await expect(requireLoggedInMemberId("/producer")).resolves.toBe(
      "member-1",
    );
    expect(mocks.getLoginStatus).not.toHaveBeenCalled();
  });

  it("ログインしていない人は、開いたページを戻るページとして渡して、会員の入口へ移す", async () => {
    mocks.accessToken = undefined;

    await expect(
      requireLoggedInMemberId("/account/addresses/1"),
    ).rejects.toThrow(/^redirect:\/login\?next=%2Faccount%2Faddresses%2F1$/);
    expect(mocks.getCurrentMemberId).not.toHaveBeenCalled();
  });

  it("ログインの途中の会員は、開いたページを戻るページとして渡して、2段階認証の確認へ移す(AUTH-013)", async () => {
    mocks.getLoginStatus.mockResolvedValue({
      status: "second_factor_required",
      accountKind: "member",
    });

    await expect(requireLoggedInMemberId("/producer")).rejects.toThrow(
      /^redirect:\/second-factor\?next=%2Fproducer$/,
    );
  });

  it.each(["signed_in", "second_factor_required"] as const)(
    "管理者のログインの状態(%s)の人は、開いたページを戻るページとして渡して、会員の入口へ移す(AUTH-008)",
    async (status) => {
      mocks.getLoginStatus.mockResolvedValue({ status, accountKind: "admin" });

      await expect(requireLoggedInMemberId("/producer")).rejects.toThrow(
        /^redirect:\/login\?next=%2Fproducer$/,
      );
    },
  );

  it("受け付けないログインの状態の人は、開いたページを戻るページとして渡して、会員の入口へ移す", async () => {
    mocks.getLoginStatus.mockResolvedValue(null);

    await expect(requireLoggedInMemberId("/producer")).rejects.toThrow(
      /^redirect:\/login\?next=%2Fproducer$/,
    );
  });
});

describe("requireLoggedInMember", () => {
  it("ログインを終えた会員には、会員の id と、確かめたアクセストークンを返す(AUTH-040)", async () => {
    mocks.getCurrentMemberId.mockResolvedValue("member-1");

    await expect(requireLoggedInMember("/producer")).resolves.toEqual({
      memberId: "member-1",
      accessToken: "access",
    });
    expect(mocks.getCurrentMemberId).toHaveBeenCalledWith("access");
  });

  it("受け付けないログインの状態の人は、アクセストークンを返さず、会員の入口へ移す", async () => {
    mocks.getLoginStatus.mockResolvedValue(null);

    await expect(requireLoggedInMember("/producer")).rejects.toThrow(
      /^redirect:\/login\?next=%2Fproducer$/,
    );
  });
});

describe("getLoggedInMember", () => {
  it("ログインを終えた会員には、会員の id と、確かめたアクセストークンを返す", async () => {
    mocks.getCurrentMemberId.mockResolvedValue("member-1");

    await expect(getLoggedInMember()).resolves.toEqual({
      memberId: "member-1",
      accessToken: "access",
    });
  });

  it("ログインしていない人には、null を返す", async () => {
    mocks.accessToken = undefined;

    await expect(getLoggedInMember()).resolves.toBeNull();
    expect(mocks.getCurrentMemberId).not.toHaveBeenCalled();
  });

  it("受け付けないログインの状態の人(ログインの途中を含む)には、null を返す", async () => {
    mocks.getCurrentMemberId.mockResolvedValue(null);

    await expect(getLoggedInMember()).resolves.toBeNull();
  });
});
