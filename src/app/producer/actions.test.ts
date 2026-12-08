import { beforeEach, describe, expect, it, vi } from "vitest";

// 生産者の画面の部品を使う許可の入口(IF-020)を確かめる。ブラウザーから届く値は、画面の名前だけである。
// 生産者の状態と、許可を作る処理は、モジュールのテスト(src/modules/producer/screen.test.ts)で確かめる。

const mocks = vi.hoisted(() => ({
  getLoggedInMember: vi.fn(),
  createProducerScreenSession: vi.fn(),
}));

vi.mock("@/lib/current-member", () => ({
  getLoggedInMember: mocks.getLoggedInMember,
}));
vi.mock("@/modules/producer", () => ({
  createProducerScreenSession: mocks.createProducerScreenSession,
}));
vi.mock("@/modules/stripe", async () => {
  const accountSession = await vi.importActual<
    typeof import("@/modules/stripe/account-session")
  >("@/modules/stripe/account-session");
  return { isProducerScreen: accountSession.isProducerScreen };
});

import { fetchProducerClientSecret } from "./actions";

const member = { memberId: "member-1", accessToken: "access-1" };

beforeEach(() => {
  mocks.getLoggedInMember.mockReset();
  mocks.createProducerScreenSession.mockReset();
});

describe("fetchProducerClientSecret", () => {
  it("ログインしている生産者には、その画面の部品を使う許可の client_secret を返す", async () => {
    mocks.getLoggedInMember.mockResolvedValue(member);
    mocks.createProducerScreenSession.mockResolvedValue({
      status: "created",
      clientSecret: "accs_secret_1",
    });

    await expect(fetchProducerClientSecret("onboarding")).resolves.toBe(
      "accs_secret_1",
    );
    // 生産者の表は、その人のログインの状態で読む(AUTH-040)。
    expect(mocks.createProducerScreenSession).toHaveBeenCalledWith(
      "access-1",
      "onboarding",
    );
  });

  it.each(["payouts", "account_onboarding", "", null, { screen: "home" }])(
    "決めた画面の名前でない値(%s)は、ログインを確かめる前に断り、許可を作らない(ほかの部品の許可を取れないようにする)",
    async (screen) => {
      await expect(fetchProducerClientSecret(screen)).rejects.toThrow();
      expect(mocks.getLoggedInMember).not.toHaveBeenCalled();
      expect(mocks.createProducerScreenSession).not.toHaveBeenCalled();
    },
  );

  it("ログインしていない人(ログインの途中を含む)には、許可を作らない(AUTH-007)", async () => {
    mocks.getLoggedInMember.mockResolvedValue(null);

    await expect(fetchProducerClientSecret("home")).rejects.toThrow();
    expect(mocks.createProducerScreenSession).not.toHaveBeenCalled();
  });

  it.each(["not_producer", "no_stripe_account"])(
    "許可を作れないとき(%s)は、誤りを投げる(部品の場所に、読み込めないことを示す。IF-102)",
    async (status) => {
      mocks.getLoggedInMember.mockResolvedValue(member);
      mocks.createProducerScreenSession.mockResolvedValue({ status });

      await expect(fetchProducerClientSecret("settings")).rejects.toThrow();
    },
  );

  it("呼ばれるたびに、ログインと生産者の役割を確かめる(AUTH-030)", async () => {
    mocks.getLoggedInMember.mockResolvedValue(member);
    mocks.createProducerScreenSession.mockResolvedValue({
      status: "created",
      clientSecret: "accs_secret_1",
    });

    await fetchProducerClientSecret("home");
    await fetchProducerClientSecret("home");

    expect(mocks.getLoggedInMember).toHaveBeenCalledTimes(2);
    expect(mocks.createProducerScreenSession).toHaveBeenCalledTimes(2);
  });
});
