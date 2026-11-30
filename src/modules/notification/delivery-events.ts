import { NOTIFICATION_ID_TAG } from "./mail-sender";
import type { NotificationStore } from "./store";

// メールを送るサービス(Resend)の知らせを受けて、届かなかったことを記録する(基本設計書の IF-107)。
// 署名は、入口が確かめてから渡す(SYS-050)。
// 知らせは、送るときに付けたタグ(notification_id)で、送った知らせ(ENT-023)の行を引く。
// 同じ知らせを何度受けても、順番が入れ替わっても、最初に記録した日時が残る(markUndelivered は、空のときだけ入れる)。

// 届かなかったとする知らせの種類。
//   email.bounced: 宛先のメールサーバーが、恒久的に受け付けなかった。
//   email.suppressed: Resend が、その宛先には送らないと決めた。
//   email.failed: Resend が、送れなかった。同じ鍵の送り直しは、24時間は受け付けられない(IF-105)。
const undeliveredTypes: ReadonlySet<string> = new Set([
  "email.bounced",
  "email.suppressed",
  "email.failed",
]);

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 署名を確かめたあとの知らせ。中身の形は、知らせの種類で違うため、使う値だけを、確かめながら読む。
export type DeliveryEvent = { type: string; data?: unknown };

export type DeliveryEventDeps = {
  store: NotificationStore;
  now: () => Date;
};

export type DeliveryEventOutcome =
  "recorded" | "ignored" | "not_found" | "already_skipped";

export async function recordDeliveryEvent(
  deps: DeliveryEventDeps,
  event: DeliveryEvent,
): Promise<DeliveryEventOutcome> {
  if (!undeliveredTypes.has(event.type)) {
    return "ignored";
  }
  const id = readString(event.data, "tags", NOTIFICATION_ID_TAG);
  if (!id || !uuidPattern.test(id)) {
    // このサイトの「知らせ」は、どのメールにもタグを付けて送るため、ふつうは起きない。
    // 知らせの形が想定と違うと、届かなかったことがひとつも記録されないため、気づけるように出す。宛先は出さない。
    console.warn(
      `届かなかったことの知らせ(${event.type})から、知らせの id を読めなかった: email_id ${readTopString(event.data, "email_id") ?? "なし"}`,
    );
    return "ignored";
  }
  const notification = await deps.store.find(id);
  if (!notification) {
    // 申し込みが消えて、知らせも消えた(AUTH-019)。記録するものはない。
    return "not_found";
  }
  if (notification.skipped_at) {
    return "already_skipped";
  }
  if (event.type === "email.failed") {
    // 送れなかった理由は、設定の誤り(上限、ドメインなど)のことがあるため、誤りとして出す。宛先は出さない。
    console.error(
      `知らせ ${id} を、メールを送るサービスが送れなかった: ${readString(event.data, "failed", "reason") ?? "理由なし"}`,
    );
  }
  await deps.store.markUndelivered(id, deps.now());
  return "recorded";
}

// data[group][key] が文字列なら返す。
function readString(
  data: unknown,
  group: string,
  key: string,
): string | undefined {
  if (typeof data !== "object" || data === null) {
    return undefined;
  }
  const inner: unknown = (data as Record<string, unknown>)[group];
  if (typeof inner !== "object" || inner === null) {
    return undefined;
  }
  const value: unknown = (inner as Record<string, unknown>)[key];
  return typeof value === "string" ? value : undefined;
}

// data[key] が文字列なら返す。
function readTopString(data: unknown, key: string): string | undefined {
  if (typeof data !== "object" || data === null) {
    return undefined;
  }
  const value: unknown = (data as Record<string, unknown>)[key];
  return typeof value === "string" ? value : undefined;
}
