import { beforeEach, describe, expect, it, vi } from "vitest";

// 生産者の画面のページの行き先の決まりを確かめる(AUTH-007、AUTH-030)。
// ログインしていない人と、ログインの途中の人の行き先は、requireLoggedInMemberId が決める。
// 生産者の状態をデータベースで読む処理は、モジュールのテスト(src/modules/producer/screen.test.ts)で確かめる。

const mocks = vi.hoisted(() => ({
  requireLoggedInMemberId: vi.fn(),
  getProducerScreenState: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
}));
vi.mock("./current-member", () => ({
  requireLoggedInMemberId: mocks.requireLoggedInMemberId,
}));
vi.mock("@/modules/producer", () => ({
  getProducerScreenState: mocks.getProducerScreenState,
}));

import { requireProducer } from "./current-producer";

const producer = {
  producerId: "producer-1",
  stripeAccountId: "acct_1",
  requirementsDue: false,
  requirementsDeadline: null,
  paymentsEnabled: true,
};

beforeEach(() => {
  mocks.requireLoggedInMemberId.mockReset();
  mocks.getProducerScreenState.mockReset();
});

describe("requireProducer", () => {
  it("生産者の役割がある会員には、会員の id と生産者の状態を返す", async () => {
    mocks.requireLoggedInMemberId.mockResolvedValue("member-1");
    mocks.getProducerScreenState.mockResolvedValue(producer);

    await expect(requireProducer("/producer")).resolves.toEqual({
      memberId: "member-1",
      producer,
    });
    expect(mocks.getProducerScreenState).toHaveBeenCalledWith("member-1");
  });

  it("ログインのあとに戻るページとして、開いたページのパスを渡す", async () => {
    mocks.requireLoggedInMemberId.mockResolvedValue("member-1");
    mocks.getProducerScreenState.mockResolvedValue(producer);

    await requireProducer("/producer/onboarding");

    expect(mocks.requireLoggedInMemberId).toHaveBeenCalledWith(
      "/producer/onboarding",
    );
  });

  it("生産者の役割がない会員と、役割が外れた生産者には、ページがないことを示す", async () => {
    mocks.requireLoggedInMemberId.mockResolvedValue("member-1");
    mocks.getProducerScreenState.mockResolvedValue(null);

    await expect(requireProducer("/producer")).rejects.toThrow("notFound");
  });

  it("ログインしていない人は、生産者の状態を読まない(行き先は requireLoggedInMemberId が決める)", async () => {
    mocks.requireLoggedInMemberId.mockRejectedValue(
      new Error("redirect:/login?next=%2Fproducer"),
    );

    await expect(requireProducer("/producer")).rejects.toThrow(
      "redirect:/login?next=%2Fproducer",
    );
    expect(mocks.getProducerScreenState).not.toHaveBeenCalled();
  });

  it("呼ばれるたびに、生産者の状態をデータベースで読む(AUTH-030)", async () => {
    mocks.requireLoggedInMemberId.mockResolvedValue("member-1");
    mocks.getProducerScreenState.mockResolvedValue(producer);

    await requireProducer("/producer");
    await requireProducer("/producer/settings");

    expect(mocks.getProducerScreenState).toHaveBeenCalledTimes(2);
  });
});
