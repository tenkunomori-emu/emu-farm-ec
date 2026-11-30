import { createHmac } from "node:crypto";

// Resend の知らせ(Svix の形)を、テスト用の鍵で署名して作る道具(基本設計書の TST-037)。
// 署名は、「id.時刻.本文」を、鍵の whsec_ のあとを base64 で戻した値で HMAC-SHA256 にかけ、base64 にしたもの
// (Svix の公式ページ「Verifying Webhooks Manually」)。

export const testResendWebhookSecret = `whsec_${Buffer.from(
  "test-resend-webhook-secret-0123",
).toString("base64")}`;

export function signResendWebhook(
  payload: string,
  options: { secret?: string; id?: string; timestamp?: Date } = {},
): Headers {
  const secret = options.secret ?? testResendWebhookSecret;
  const id = options.id ?? "msg_test";
  const timestamp = String(
    Math.floor((options.timestamp ?? new Date()).getTime() / 1000),
  );
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const signature = createHmac("sha256", key)
    .update(`${id}.${timestamp}.${payload}`)
    .digest("base64");
  return new Headers({
    "svix-id": id,
    "svix-timestamp": timestamp,
    "svix-signature": `v1,${signature}`,
  });
}

// Resend の知らせの本文。tags に、送るときに付けた知らせの id が入る。
export function resendEventPayload(
  type: string,
  notificationId: string | null,
): string {
  return JSON.stringify({
    type,
    created_at: new Date().toISOString(),
    data: {
      email_id: "00000000-0000-4000-8000-0000000000ee",
      to: ["to@example.com"],
      ...(notificationId ? { tags: { notification_id: notificationId } } : {}),
      ...(type === "email.failed" ? { failed: { reason: "test" } } : {}),
    },
  });
}
