import { beforeEach, describe, expect, it, vi } from "vitest";

// 2段階認証の確認(SCR-025)と、2段階認証の手段(SCR-028)の行き先の決まりを確かめる
// (基本設計書の AUTH-023、AUTH-046)。ログインの状態をデータベースで確かめる処理は、モジュールとデータベースのテストで確かめる。

const mocks = vi.hoisted(() => ({
  accessToken: undefined as string | undefined,
  getLoginStatus: vi.fn(),
  getPendingSecondFactor: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: () => {} }));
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
vi.mock("@/modules/notification", () => ({ sendNotification: vi.fn() }));
vi.mock("@/modules/account", async () => {
  const cookie = await vi.importActual<
    typeof import("@/modules/account/login-cookie")
  >("@/modules/account/login-cookie");
  return {
    ...cookie,
    getLoginStatus: mocks.getLoginStatus,
    getPendingSecondFactor: mocks.getPendingSecondFactor,
  };
});

import {
  requirePendingSecondFactor,
  requireSignedInForMethods,
} from "./current-login";

const pending = { accountKind: "member", needsEnrollment: false };

beforeEach(() => {
  mocks.accessToken = "access";
  mocks.getLoginStatus.mockReset();
  mocks.getPendingSecondFactor.mockReset();
});

describe("requirePendingSecondFactor", () => {
  it("ログインの途中の人を通し、その段階を返す", async () => {
    mocks.getLoginStatus.mockResolvedValue({
      status: "second_factor_required",
      accountKind: "member",
    });
    mocks.getPendingSecondFactor.mockResolvedValue(pending);

    await expect(requirePendingSecondFactor("/producer")).resolves.toEqual(
      pending,
    );
  });

  it("ログインしていない人は、戻るページを引き継いで、会員の入口へ移す", async () => {
    mocks.accessToken = undefined;

    await expect(requirePendingSecondFactor("/producer")).rejects.toThrow(
      /^redirect:\/login\?next=%2Fproducer$/,
    );
    expect(mocks.getLoginStatus).not.toHaveBeenCalled();
  });

  it("ログインの途中が期限を過ぎている人は、戻るページを引き継いで、会員の入口へ移す", async () => {
    mocks.getLoginStatus.mockResolvedValue(null);
    mocks.getPendingSecondFactor.mockResolvedValue(null);

    await expect(requirePendingSecondFactor("/producer")).rejects.toThrow(
      /^redirect:\/login\?next=%2Fproducer$/,
    );
  });

  it("戻るページがないときは、何も付けずに、会員の入口へ移す", async () => {
    mocks.accessToken = undefined;

    await expect(requirePendingSecondFactor()).rejects.toThrow(
      /^redirect:\/login$/,
    );
  });

  it("ログインを終えた会員は、戻るページへ移す", async () => {
    mocks.getLoginStatus.mockResolvedValue({
      status: "signed_in",
      accountKind: "member",
    });

    await expect(requirePendingSecondFactor("/producer")).rejects.toThrow(
      /^redirect:\/producer$/,
    );
  });

  it("ログインを終えた会員は、戻るページが受け付けないパスのとき、注文の履歴へ移す", async () => {
    mocks.getLoginStatus.mockResolvedValue({
      status: "signed_in",
      accountKind: "member",
    });

    await expect(requirePendingSecondFactor("//example.com")).rejects.toThrow(
      /^redirect:\/account\/orders$/,
    );
  });

  it("ログインを終えた管理者は、戻るページを使わず、管理者の画面へ移す", async () => {
    mocks.getLoginStatus.mockResolvedValue({
      status: "signed_in",
      accountKind: "admin",
    });

    await expect(requirePendingSecondFactor("/producer")).rejects.toThrow(
      /^redirect:\/admin$/,
    );
  });
});

describe("requireSignedInForMethods", () => {
  it.each(["member", "admin"] as const)(
    "ログインを終えた人(%s)を通し、アクセストークンとアカウントの種類を返す",
    async (accountKind) => {
      mocks.getLoginStatus.mockResolvedValue({
        status: "signed_in",
        accountKind,
      });

      await expect(requireSignedInForMethods()).resolves.toEqual({
        accessToken: "access",
        accountKind,
      });
    },
  );

  it("ログインしていない人は、手段のページを戻るページとして渡して、会員の入口へ移す", async () => {
    mocks.accessToken = undefined;

    await expect(requireSignedInForMethods()).rejects.toThrow(
      /^redirect:\/login\?next=%2Fsecond-factor%2Fmethods$/,
    );
    expect(mocks.getLoginStatus).not.toHaveBeenCalled();
  });

  it("ログインの途中の人は、手段のページを戻るページとして渡して、2段階認証の確認へ移す", async () => {
    mocks.getLoginStatus.mockResolvedValue({
      status: "second_factor_required",
      accountKind: "member",
    });

    await expect(requireSignedInForMethods()).rejects.toThrow(
      /^redirect:\/second-factor\?next=%2Fsecond-factor%2Fmethods$/,
    );
  });

  it("受け付けないログインの状態の人は、手段のページを戻るページとして渡して、会員の入口へ移す", async () => {
    mocks.getLoginStatus.mockResolvedValue(null);

    await expect(requireSignedInForMethods()).rejects.toThrow(
      /^redirect:\/login\?next=%2Fsecond-factor%2Fmethods$/,
    );
  });
});
