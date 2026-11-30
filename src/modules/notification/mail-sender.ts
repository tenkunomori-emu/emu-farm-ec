import { type ErrorResponse, Resend } from "resend";

import type { Mail } from "./templates";

// メールを送るサービス(Resend。基本設計書の IF-002)を呼ぶ口。単体テストでは、置き換えたものを渡す(TST-021)。

// reason が "recipient_rejected" のときは、Resend が宛先を受け付けなかった。送り直しても届かない(IF-107)。
// ほかの reason は、Resend の誤りの名前である。送り直す(IF-105)。
export type SendResult = { ok: true } | { ok: false; reason: string };

export const RECIPIENT_REJECTED = "recipient_rejected";

export type MailSender = {
  // notificationId には、知らせの id を渡す。二重に送らないための鍵と、Resend の知らせで行を引くためのタグに使う。
  // Resend は、同じ鍵で同じ中身の求めを、24時間は二度送らない(IF-105)。
  send(mail: Mail, notificationId: string): Promise<SendResult>;
};

// Resend の知らせ(届かなかったこと。IF-107)の data.tags に、この名前で知らせの id が入る。
export const NOTIFICATION_ID_TAG = "notification_id";

export function resendEmailOptions(
  from: string,
  mail: Mail,
  notificationId: string,
) {
  return {
    from,
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    tags: [{ name: NOTIFICATION_ID_TAG, value: notificationId }],
  };
}

// 宛先の形が受け付けられないとき、Resend は、422 の validation_error を返し、message で to の欄を指す
// (2026-11-30 に、開発の鍵で、形の正しくない宛先に送って確かめた。message は「Invalid `to` field. ...」)。
// 宛先を受け付けなかったとするのは、message が to の欄を指すときだけにする。
// ほかの欄(件名、本文、タグ)の誤りは、サイトの不具合であり、直せば届くため、送り直す(IF-105)。
// 同じ validation_error でも、403(送り元のドメインが確認されていない)などは、設定を直せば届くため、送り直す。
export function toSendResult(error: ErrorResponse | null): SendResult {
  if (!error) {
    return { ok: true };
  }
  if (
    error.name === "validation_error" &&
    error.statusCode === 422 &&
    error.message.includes("`to`")
  ) {
    return { ok: false, reason: RECIPIENT_REJECTED };
  }
  return { ok: false, reason: error.name };
}

export function createResendMailSender(
  apiKey: string,
  from: string,
): MailSender {
  const resend = new Resend(apiKey);
  return {
    async send(mail, notificationId) {
      // SDK は、通信の失敗も含め、例外を投げずに error で返す。
      const { error } = await resend.emails.send(
        resendEmailOptions(from, mail, notificationId),
        { idempotencyKey: notificationId },
      );
      return toSendResult(error);
    },
  };
}
