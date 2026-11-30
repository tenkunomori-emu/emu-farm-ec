import { verifyResendWebhook } from "@/lib/resend-webhook";
import { recordDeliveryEvent } from "@/modules/notification";

// メールを送るサービス(Resend)の知らせの入口(基本設計書の IF-107)。
// 署名を確かめ、知らせのモジュールを呼ぶだけにする(SYS-050)。署名を確かめられない知らせは、受け付けない(TST-037)。
// 200 以外を返すと、Resend は、あとで送り直す。記録に失敗したときは、送り直してもらうため、500 を返す。

export async function POST(request: Request): Promise<Response> {
  const apiKey = process.env.RESEND_API_KEY;
  const webhookSecret = process.env.RESEND_WEBHOOK_SECRET;
  if (!apiKey || !webhookSecret) {
    // 鍵がないまま、確かめずに受け付けることはしない。
    console.error(
      "メールを送るサービスの知らせを受けられない: RESEND_API_KEY か RESEND_WEBHOOK_SECRET が設定されていない",
    );
    return new Response("Not configured", { status: 500 });
  }

  // 署名は、加工していない本文で確かめる。
  const payload = await request.text();
  let event;
  try {
    event = verifyResendWebhook(payload, request.headers, {
      apiKey,
      webhookSecret,
    });
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }

  try {
    await recordDeliveryEvent(event);
  } catch (error) {
    console.error("メールを送るサービスの知らせの記録に失敗した", error);
    return Response.json({ ok: false }, { status: 500 });
  }
  return Response.json({ ok: true });
}
