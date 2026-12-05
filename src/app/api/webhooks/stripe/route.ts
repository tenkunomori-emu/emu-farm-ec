import { sendNotification } from "@/modules/notification";
import { syncProducerStripeAccountByAccountId } from "@/modules/producer";
import { createStripeGateway, StripeBlockedError } from "@/modules/stripe";

// Stripe の知らせ(Webhook)の入口(基本設計書の IF-042〜IF-046、SYS-050)。
// 署名は「Stripe の窓口」が確かめ、知らせの種類で決まるモジュールに渡すだけにする。署名を確かめられない知らせは、受け付けない。
// 知らせは合図として使い、指すものを Stripe から読み直す(IF-043)。処理を終えてから、受け取ったと返す(IF-045)。
// 処理に失敗したときは 500 を返し、Stripe の送り直しに任せる。
//
// 扱うのは、生産者のアカウントの状態の知らせ(IF-053)である。支払い、返金、不審請求、Checkout Session の知らせ(IF-049〜IF-052)は、
// 扱う機能を作るまで、署名を確かめて、受け取ったと返すだけにする。受け取れなかったと返すと、Stripe が送り直し続けるためである。
// 生産者の記録にないアカウントの知らせも、受け取ったと返す(議事録_2026_1205)。

const PRODUCER_ACCOUNT_EVENTS: ReadonlySet<string> = new Set([
  "v2.core.account[configuration.merchant].capability_status_updated",
  "v2.core.account[requirements].updated",
  "v2.core.account[future_requirements].updated",
]);

export async function POST(request: Request): Promise<Response> {
  let gateway;
  try {
    gateway = createStripeGateway();
  } catch (error) {
    // 鍵の置き間違い(OPS-010)のときは、確かめずに受け付けることはしない。
    console.error(
      "Stripe の知らせを受けられない: Stripe の窓口を作れない",
      error,
    );
    return new Response("Not configured", { status: 500 });
  }

  // 署名は、加工していない本文で確かめる。
  const payload = await request.text();
  let event;
  try {
    event = gateway.parseEventNotification(
      payload,
      request.headers.get("stripe-signature") ?? "",
    );
  } catch (error) {
    // 署名の鍵がないとき(設定の誤り)は 500 を返し、署名が合わないときは 400 を返す。
    if (error instanceof StripeBlockedError) {
      console.error("Stripe の知らせを受けられない", error);
      return new Response("Not configured", { status: 500 });
    }
    return new Response("Invalid signature", { status: 400 });
  }

  if (!PRODUCER_ACCOUNT_EVENTS.has(event.type) || !event.accountId) {
    return Response.json({ ok: true });
  }

  try {
    const result = await syncProducerStripeAccountByAccountId(event.accountId);
    if (result.outcome === "notified") {
      // 送れなかった知らせは、5分ごとの処理が送り直す(OPS-035)。sendNotification は、例外を投げない。
      await sendNotification(result.notificationId);
    }
  } catch (error) {
    // ログには、知らせの id と種類だけを出す。
    console.error(
      `Stripe の知らせの処理に失敗した(知らせ ${event.id}、種類 ${event.type})`,
      error,
    );
    return Response.json({ ok: false }, { status: 500 });
  }
  return Response.json({ ok: true });
}
