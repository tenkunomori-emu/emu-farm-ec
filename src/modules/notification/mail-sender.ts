import { Resend } from "resend";

import type { Mail } from "./templates";

// メールを送るサービス(Resend。基本設計書の IF-002)を呼ぶ口。単体テストでは、置き換えたものを渡す(TST-021)。

export type SendResult = { ok: true } | { ok: false; reason: string };

export type MailSender = {
  // idempotencyKey には、知らせの id を渡す。Resend は、同じ鍵で同じ中身の求めを、24時間は二度送らない(IF-105)。
  send(mail: Mail, idempotencyKey: string): Promise<SendResult>;
};

export function createResendMailSender(
  apiKey: string,
  from: string,
): MailSender {
  const resend = new Resend(apiKey);
  return {
    async send(mail, idempotencyKey) {
      // SDK は、通信の失敗も含め、例外を投げずに error で返す。
      const { error } = await resend.emails.send(
        { from, to: mail.to, subject: mail.subject, text: mail.text },
        { idempotencyKey },
      );
      return error ? { ok: false, reason: error.name } : { ok: true };
    },
  };
}
