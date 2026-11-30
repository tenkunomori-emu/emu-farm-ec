import { Resend, type WebhookEventPayload } from "resend";

// メールを送るサービス(Resend)の知らせの署名を確かめる(基本設計書の IF-107、TST-037)。
// 計算は自分で書かず、Resend の SDK に任せる(Resend の公式ページ「Verify Webhooks Requests」)。
// SDK は、署名が合わない、時刻が古い、ヘッダーがないときに、例外を投げる。
// 本文は、加工していない文字列を渡す。JSON として読んでから文字列に戻すと、署名が合わなくなる。

export type ResendWebhookKeys = {
  apiKey: string;
  webhookSecret: string;
};

export function verifyResendWebhook(
  payload: string,
  headers: Headers,
  keys: ResendWebhookKeys,
): WebhookEventPayload {
  return new Resend(keys.apiKey).webhooks.verify({
    payload,
    headers: {
      id: headers.get("svix-id") ?? "",
      timestamp: headers.get("svix-timestamp") ?? "",
      signature: headers.get("svix-signature") ?? "",
    },
    webhookSecret: keys.webhookSecret,
  });
}
