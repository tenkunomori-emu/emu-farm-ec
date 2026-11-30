import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  resendEventPayload,
  signResendWebhook,
  testResendWebhookSecret,
} from "../../../../../tests/support/resend-webhook";

// 入口は、署名を確かめ、モジュールを呼ぶだけである(SYS-050)。モジュールの処理は、モジュールの単体テストで確かめる。
// ここでは、モジュールを置き換え、署名を確かめられない知らせを受け付けないこと(TST-037)と、応答を確かめる。

const mocks = vi.hoisted(() => ({ recordDeliveryEvent: vi.fn() }));

vi.mock("@/modules/notification", () => ({
  recordDeliveryEvent: mocks.recordDeliveryEvent,
}));

import { POST } from "./route";

const notificationId = "00000000-0000-4000-8000-000000000001";
const payload = resendEventPayload("email.bounced", notificationId);

function request(body: string, headers: Headers): Request {
  return new Request("http://localhost/api/webhooks/resend", {
    method: "POST",
    body,
    headers,
  });
}

beforeEach(() => {
  mocks.recordDeliveryEvent.mockReset();
  mocks.recordDeliveryEvent.mockResolvedValue("recorded");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("RESEND_WEBHOOK_SECRET", testResendWebhookSecret);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/webhooks/resend", () => {
  it("署名の合う知らせを受け、モジュールに渡し、200 を返す", async () => {
    const response = await POST(request(payload, signResendWebhook(payload)));

    expect(response.status).toBe(200);
    expect(mocks.recordDeliveryEvent).toHaveBeenCalledTimes(1);
    expect(mocks.recordDeliveryEvent.mock.calls[0][0]).toMatchObject({
      type: "email.bounced",
      data: { tags: { notification_id: notificationId } },
    });
  });

  it("署名のない知らせは、400 を返し、何も記録しない", async () => {
    const response = await POST(request(payload, new Headers()));

    expect(response.status).toBe(400);
    expect(mocks.recordDeliveryEvent).not.toHaveBeenCalled();
  });

  it("署名の合わない知らせは、400 を返し、何も記録しない", async () => {
    const headers = signResendWebhook(payload);
    const response = await POST(
      request(payload.replace("email.bounced", "email.failed"), headers),
    );

    expect(response.status).toBe(400);
    expect(mocks.recordDeliveryEvent).not.toHaveBeenCalled();
  });

  it("鍵が置かれていないときは、500 を返し、確かめずに受け付けることはしない", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("RESEND_WEBHOOK_SECRET", "");

    const response = await POST(request(payload, signResendWebhook(payload)));

    expect(response.status).toBe(500);
    expect(mocks.recordDeliveryEvent).not.toHaveBeenCalled();
  });

  it("記録に失敗したときは、Resend に送り直してもらうため、500 を返す", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.recordDeliveryEvent.mockRejectedValue(new Error("記録できない"));

    const response = await POST(request(payload, signResendWebhook(payload)));

    expect(response.status).toBe(500);
  });
});
