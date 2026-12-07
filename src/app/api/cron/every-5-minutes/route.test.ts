import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 入口は、だれのリクエストかを確かめ、モジュールを呼ぶだけである(SYS-050)。モジュールの処理は、モジュールの単体テストで確かめる
// (src/modules/notification/send.serial.test.ts)。ここでは、モジュールを置き換え、秘密の値のない呼び出しを受け付けないこと(TST-037)と、
// 5分ごとの処理(OPS-035)を呼ぶことを確かめる。

const notificationMocks = vi.hoisted(() => ({
  resendUnsentNotifications: vi.fn(),
}));

vi.mock("@/modules/notification", () => notificationMocks);

import { GET } from "./route";

const secret = "test-cron-secret";

function request(authorization?: string): Request {
  const headers = new Headers();
  if (authorization) {
    headers.set("authorization", authorization);
  }
  return new Request("http://localhost/api/cron/every-5-minutes", { headers });
}

beforeEach(() => {
  notificationMocks.resendUnsentNotifications.mockResolvedValue(undefined);
  vi.stubEnv("CRON_SECRET", secret);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe("5分ごとの処理の入口", () => {
  it("秘密の値のない呼び出しと、違う値の呼び出しは、401 を返し、処理を呼ばない(TST-037)", async () => {
    expect((await GET(request())).status).toBe(401);
    expect((await GET(request("Bearer wrong-secret"))).status).toBe(401);
    expect(notificationMocks.resendUnsentNotifications).not.toHaveBeenCalled();
  });

  it("秘密の値が合う呼び出しは、メールの送り直しを呼び、成功を返す(OPS-035)", async () => {
    const response = await GET(request(`Bearer ${secret}`));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(notificationMocks.resendUnsentNotifications).toHaveBeenCalledTimes(
      1,
    );
  });

  it("メールの送り直しが例外を投げたときは、500 を返す", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    notificationMocks.resendUnsentNotifications.mockRejectedValue(
      new Error("接続できない"),
    );

    const response = await GET(request(`Bearer ${secret}`));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ ok: false });
  });
});
