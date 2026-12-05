import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 入口は、だれのリクエストかを確かめ、モジュールを呼ぶだけである(SYS-050)。モジュールの処理は、モジュールの単体テストで確かめる
// (src/modules/account/cleanup.serial.test.ts)。ここでは、モジュールを置き換え、秘密の値のない呼び出しを受け付けないこと(TST-037)と、
// 1時間ごとの処理(OPS-039、OPS-050)をすべて呼び、1つが失敗しても残りを呼ぶことを確かめる。

const mocks = vi.hoisted(() => ({
  deleteExpiredApplications: vi.fn(),
  deleteWithdrawnAccounts: vi.fn(),
  deleteFinishedLinks: vi.fn(),
  deleteExpiredPendingLogins: vi.fn(),
  deleteIdleLoginThrottles: vi.fn(),
}));
const producerMocks = vi.hoisted(() => ({
  createPendingProducerStripeAccounts: vi.fn(),
}));

const notificationMocks = vi.hoisted(() => ({
  sendNotification: vi.fn(),
}));

vi.mock("@/modules/account", () => mocks);
vi.mock("@/modules/producer", () => producerMocks);
vi.mock("@/modules/notification", () => notificationMocks);

import { GET } from "./route";

const secret = "test-cron-secret";

function request(authorization?: string): Request {
  const headers = new Headers();
  if (authorization) {
    headers.set("authorization", authorization);
  }
  return new Request("http://localhost/api/cron/every-hour", { headers });
}

beforeEach(() => {
  mocks.deleteExpiredApplications.mockResolvedValue({ deleted: 0, failed: 0 });
  mocks.deleteWithdrawnAccounts.mockResolvedValue({ deleted: 0, failed: 0 });
  mocks.deleteFinishedLinks.mockResolvedValue(0);
  mocks.deleteExpiredPendingLogins.mockResolvedValue(0);
  mocks.deleteIdleLoginThrottles.mockResolvedValue(0);
  producerMocks.createPendingProducerStripeAccounts.mockResolvedValue({
    created: 0,
    failed: 0,
    notificationIds: [],
  });
  notificationMocks.sendNotification.mockResolvedValue("sent");
  vi.stubEnv("CRON_SECRET", secret);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe("1時間ごとの処理の入口", () => {
  it("秘密の値のない呼び出しと、違う値の呼び出しは、401 を返し、処理を呼ばない(TST-037)", async () => {
    expect((await GET(request())).status).toBe(401);
    expect((await GET(request("Bearer wrong-secret"))).status).toBe(401);

    for (const fn of [
      ...Object.values(mocks),
      ...Object.values(producerMocks),
      ...Object.values(notificationMocks),
    ]) {
      expect(fn).not.toHaveBeenCalled();
    }
  });

  it("消せなかった退会した会員のアカウントの消し直しを含め、1時間ごとの処理をすべて呼ぶ(OPS-039、AUTH-038)", async () => {
    const response = await GET(request(`Bearer ${secret}`));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    for (const fn of [
      ...Object.values(mocks),
      ...Object.values(producerMocks),
    ]) {
      expect(fn).toHaveBeenCalledTimes(1);
    }
  });

  it("消し直せなかったアカウントがあるときは 500 を返し、ほかの処理は呼ぶ", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.deleteWithdrawnAccounts.mockResolvedValue({ deleted: 0, failed: 1 });

    const response = await GET(request(`Bearer ${secret}`));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ ok: false });
    expect(mocks.deleteFinishedLinks).toHaveBeenCalledTimes(1);
    expect(mocks.deleteExpiredPendingLogins).toHaveBeenCalledTimes(1);
    expect(mocks.deleteIdleLoginThrottles).toHaveBeenCalledTimes(1);
  });

  it("消し直しの処理が例外を投げても 500 を返し、ほかの処理は呼ぶ", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.deleteWithdrawnAccounts.mockRejectedValue(new Error("接続できない"));

    const response = await GET(request(`Bearer ${secret}`));

    expect(response.status).toBe(500);
    expect(mocks.deleteFinishedLinks).toHaveBeenCalledTimes(1);
    expect(
      producerMocks.createPendingProducerStripeAccounts,
    ).toHaveBeenCalledTimes(1);
  });

  it("Stripe のアカウントを作れなかった生産者があるときは 500 を返し、ほかの処理は呼ぶ(IF-009)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    producerMocks.createPendingProducerStripeAccounts.mockResolvedValue({
      created: 0,
      failed: 1,
      notificationIds: [],
    });

    const response = await GET(request(`Bearer ${secret}`));

    expect(response.status).toBe(500);
    for (const fn of Object.values(mocks)) {
      expect(fn).toHaveBeenCalledTimes(1);
    }
  });

  it("Stripe のアカウントを作ったあとの読み直しで記録した知らせを送る(IF-083)", async () => {
    producerMocks.createPendingProducerStripeAccounts.mockResolvedValue({
      created: 2,
      failed: 0,
      notificationIds: ["n1", "n2"],
    });

    const response = await GET(request(`Bearer ${secret}`));

    expect(response.status).toBe(200);
    expect(notificationMocks.sendNotification.mock.calls).toEqual([
      ["n1"],
      ["n2"],
    ]);
  });

  it("作り直しの処理が例外を投げても 500 を返す", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    producerMocks.createPendingProducerStripeAccounts.mockRejectedValue(
      new Error("接続できない"),
    );

    const response = await GET(request(`Bearer ${secret}`));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ ok: false });
  });
});
