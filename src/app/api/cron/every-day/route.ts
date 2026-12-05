import { isAuthorizedCronRequest } from "@/lib/cron-auth";
import { sendNotification } from "@/modules/notification";
import { checkProducerStripeAccounts } from "@/modules/producer";

// 1日1回の定期実行の処理の入口(基本設計書の OPS-030)。だれの求めかを確かめ、モジュールを呼ぶだけにする(SYS-050)。
// 処理は、同じ回が2度呼ばれても、遅れて呼ばれても、同じ結果になるように作ってある(SYS-024、OPS-032)。
// 呼ぶ時刻は、vercel.json の crons に書く(日本時間の午前3時。利用の少ない時間)。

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

  let ok = true;

  // 生産者の Stripe のアカウントの突き合わせ(OPS-041、IF-047)。読み直しで記録した知らせ(IF-083)を送る。
  // 送れなかった知らせは、5分ごとの処理が送り直す(OPS-035)。
  try {
    const result = await checkProducerStripeAccounts();
    if (result.failed > 0) {
      ok = false;
    }
    for (const notificationId of result.notificationIds) {
      await sendNotification(notificationId);
    }
  } catch (error) {
    console.error(
      "1日1回の処理に失敗した: 生産者の Stripe のアカウントの突き合わせ",
      error,
    );
    ok = false;
  }

  return Response.json({ ok }, { status: ok ? 200 : 500 });
}
