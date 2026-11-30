import { describe, expect, it } from "vitest";

import {
  resendEventPayload,
  signResendWebhook,
  testResendWebhookSecret,
} from "../../tests/support/resend-webhook";

import { verifyResendWebhook } from "./resend-webhook";

// 署名を確かめられない知らせを、受け付けないこと(基本設計書の TST-037)。

const keys = { apiKey: "re_test", webhookSecret: testResendWebhookSecret };
const payload = resendEventPayload(
  "email.bounced",
  "00000000-0000-4000-8000-000000000001",
);

describe("verifyResendWebhook", () => {
  it("署名の合う知らせを受け付け、中身を返す", () => {
    const event = verifyResendWebhook(
      payload,
      signResendWebhook(payload),
      keys,
    );

    expect(event.type).toBe("email.bounced");
  });

  it("署名のない知らせは、受け付けない", () => {
    expect(() => verifyResendWebhook(payload, new Headers(), keys)).toThrow();
  });

  it("本文を変えた知らせは、受け付けない", () => {
    const headers = signResendWebhook(payload);

    expect(() =>
      verifyResendWebhook(
        payload.replace("email.bounced", "email.delivered"),
        headers,
        keys,
      ),
    ).toThrow();
  });

  it("違う鍵で署名した知らせは、受け付けない", () => {
    const headers = signResendWebhook(payload, {
      secret: `whsec_${Buffer.from("another-secret-0123456789abcdef").toString("base64")}`,
    });

    expect(() => verifyResendWebhook(payload, headers, keys)).toThrow();
  });

  it("時刻の古い知らせ(10分前)は、受け付けない", () => {
    const headers = signResendWebhook(payload, {
      timestamp: new Date(Date.now() - 10 * 60 * 1000),
    });

    expect(() => verifyResendWebhook(payload, headers, keys)).toThrow();
  });
});
