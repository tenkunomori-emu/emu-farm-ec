import { isAuthorizedCronRequest } from "@/lib/cron-auth";
import { resendUnsentNotifications } from "@/modules/notification";

// 5分ごとの期限で動く処理の入口(基本設計書の OPS-030)。だれの求めかを確かめ、モジュールを呼ぶだけにする(SYS-050)。
// 処理は、同じ回が2度呼ばれても、遅れて呼ばれても、同じ結果になるように作ってある(SYS-024、OPS-032)。

// next.config.ts の cacheComponents により、求めの中身を読む入口は、呼び出しのたびに動く(結果を残しておかない)。

export async function GET(request: Request): Promise<Response> {
  if (
    !isAuthorizedCronRequest(
      request.headers.get("authorization"),
      process.env.CRON_SECRET,
    )
  ) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    // メールの送り直し(OPS-035)。
    await resendUnsentNotifications();
  } catch (error) {
    console.error("5分ごとの処理に失敗した: メールの送り直し", error);
    return Response.json({ ok: false }, { status: 500 });
  }
  return Response.json({ ok: true });
}
