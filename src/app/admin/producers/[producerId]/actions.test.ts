import { beforeEach, describe, expect, it, vi } from "vitest";

// 入口は、入力を受け取り、モジュールを呼ぶだけである(SYS-050)。手段の登録をすべて消す処理は、モジュールの単体テスト
// (src/modules/account/admin-second-factor-removal.test.ts)と結合テスト(tests/integration/admin-second-factor-removal.test.ts)で
// 確かめる。ここでは、モジュールと Next.js を置き換え、生産者の詳細(SCR-048)の、手段の登録をすべて消す入口の決まりを確かめる。

const mocks = vi.hoisted(() => ({
  adminAccessToken: vi.fn(),
  removeProducerSecondFactors: vi.fn(),
  sendNotification: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({
  // 応答のあとに行う処理は、すぐに行う。
  after: (task: () => Promise<void>) => {
    void task();
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/lib/bot-check", () => ({ isHumanRequest: vi.fn() }));
vi.mock("@/modules/notification", () => ({
  sendNotification: mocks.sendNotification,
}));
vi.mock("@/modules/producer", () => ({ changeProducerFeeRate: vi.fn() }));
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
    removeProducerSecondFactors: mocks.removeProducerSecondFactors,
  };
});
vi.mock("../../access-token", () => ({
  adminAccessToken: mocks.adminAccessToken,
}));

import { submitSecondFactorRemoval } from "./actions";

const PRODUCER_ID = "30000000-0000-4000-8000-000000000001";

function form(producerId: string): FormData {
  const formData = new FormData();
  formData.set("producerId", producerId);
  return formData;
}

beforeEach(() => {
  mocks.adminAccessToken.mockReset();
  mocks.adminAccessToken.mockResolvedValue("access");
  mocks.removeProducerSecondFactors.mockReset();
  mocks.sendNotification.mockReset();
});

describe("submitSecondFactorRemoval", () => {
  it("2段階目を終えた管理者でないときは、モジュールを呼ばない(AUTH-030)", async () => {
    mocks.adminAccessToken.mockRejectedValue(
      new Error("redirect:/admin/login"),
    );

    await expect(submitSecondFactorRemoval(form(PRODUCER_ID))).rejects.toThrow(
      "redirect:/admin/login",
    );
    expect(mocks.removeProducerSecondFactors).not.toHaveBeenCalled();
  });

  it("消したら、本人への知らせを送って、生産者の詳細に結果を示す(FR-228、FR-234)", async () => {
    mocks.removeProducerSecondFactors.mockResolvedValue({
      status: "removed",
      notificationIds: ["notification-1"],
    });

    await expect(submitSecondFactorRemoval(form(PRODUCER_ID))).rejects.toThrow(
      `redirect:/admin/producers/${PRODUCER_ID}?result=second_factors_removed`,
    );
    expect(mocks.removeProducerSecondFactors).toHaveBeenCalledWith(
      "access",
      PRODUCER_ID,
    );
    expect(mocks.sendNotification).toHaveBeenCalledTimes(1);
    expect(mocks.sendNotification).toHaveBeenCalledWith("notification-1");
  });

  it("確認済みの手段がないときは、知らせを送らず、生産者の詳細に、消す手段がないことを示す", async () => {
    mocks.removeProducerSecondFactors.mockResolvedValue({
      status: "no_factors",
    });

    await expect(submitSecondFactorRemoval(form(PRODUCER_ID))).rejects.toThrow(
      `redirect:/admin/producers/${PRODUCER_ID}?result=no_second_factors`,
    );
    expect(mocks.sendNotification).not.toHaveBeenCalled();
  });

  it("役割のある生産者でないときは、知らせを送らず、生産者の詳細に、消していないことを示す(FR-234)", async () => {
    mocks.removeProducerSecondFactors.mockResolvedValue({
      status: "not_producer",
    });

    await expect(submitSecondFactorRemoval(form(PRODUCER_ID))).rejects.toThrow(
      `redirect:/admin/producers/${PRODUCER_ID}?result=second_factors_not_producer`,
    );
    expect(mocks.sendNotification).not.toHaveBeenCalled();
  });

  it("生産者の id の形が違うときは、生産者の一覧に戻す", async () => {
    mocks.removeProducerSecondFactors.mockResolvedValue({
      status: "not_producer",
    });

    await expect(
      submitSecondFactorRemoval(form("../../somewhere")),
    ).rejects.toThrow(/^redirect:\/admin\/producers$/);
  });

  it("データベースの関数が、ログインを終えた管理者でないと断ったときは、管理者の入口へ移る", async () => {
    mocks.removeProducerSecondFactors.mockResolvedValue({
      status: "not_signed_in",
    });

    await expect(submitSecondFactorRemoval(form(PRODUCER_ID))).rejects.toThrow(
      "redirect:/admin/login",
    );
    expect(mocks.sendNotification).not.toHaveBeenCalled();
  });
});
