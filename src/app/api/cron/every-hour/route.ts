import { isAuthorizedCronRequest } from "@/lib/cron-auth";
import {
  deleteExpiredApplications,
  deleteExpiredPendingLogins,
  deleteFinishedLinks,
  deleteIdleLoginThrottles,
  deleteWithdrawnAccounts,
} from "@/modules/account";
import { sendNotification } from "@/modules/notification";
import { createPendingProducerStripeAccounts } from "@/modules/producer";

// 1時間ごとの定期実行の処理の入口(基本設計書の OPS-030)。だれのリクエストかを確かめ、モジュールを呼ぶだけにする(SYS-050)。
// 処理は、同じ回が2度呼ばれても、遅れて呼ばれても、同じ結果になるように作ってある(SYS-024、OPS-032)。

// next.config.ts の cacheComponents により、リクエストの中身を読む入口は、呼び出しのたびに動く(結果をキャッシュしない)。

export async function GET(request: Request): Promise<Response> {
  if (
    !isAuthorizedCronRequest(
      request.headers.get("authorization"),
      process.env.CRON_SECRET,
    )
  ) {
    return new Response("Unauthorized", { status: 401 });
  }

  // 1つの処理が失敗しても、ほかの処理は行う。
  let ok = true;

  // 確認されなかった登録の申し込みを消す(OPS-039、AUTH-019)。
  try {
    const result = await deleteExpiredApplications();
    if (result.failed > 0) {
      ok = false;
    }
  } catch (error) {
    console.error(
      "1時間ごとの処理に失敗した: 確認されなかった申し込みの削除",
      error,
    );
    ok = false;
  }

  // 退会の書き込みのあと、消せなかったアカウントを消し直す(OPS-039、AUTH-038)。
  try {
    const result = await deleteWithdrawnAccounts();
    if (result.failed > 0) {
      ok = false;
    }
  } catch (error) {
    console.error(
      "1時間ごとの処理に失敗した: 退会した会員のアカウントの削除",
      error,
    );
    ok = false;
  }

  // 役目を終えた登録の確認とパスワードの再設定のリンクを消す(OPS-039、AUTH-018)。
  try {
    await deleteFinishedLinks();
  } catch (error) {
    console.error("1時間ごとの処理に失敗した: 期限のあるリンクの削除", error);
    ok = false;
  }

  // 期限を過ぎたログインの途中を消す(AUTH-023、AUTH-031)。
  try {
    await deleteExpiredPendingLogins();
  } catch (error) {
    console.error("1時間ごとの処理に失敗した: ログインの途中の削除", error);
    ok = false;
  }

  // 役目を終えたログインの制限の記録を消す(OPS-039、AUTH-026)。
  try {
    await deleteIdleLoginThrottles();
  } catch (error) {
    console.error(
      "1時間ごとの処理に失敗した: ログインの制限の記録の削除",
      error,
    );
    ok = false;
  }

  // Stripe のアカウントを作れなかった生産者に、作り直す(IF-009、OPS-050)。
  try {
    const result = await createPendingProducerStripeAccounts();
    if (result.failed > 0) {
      ok = false;
    }
    // 作ったあとの読み直しで記録した知らせ(IF-083)を送る。送れなかったものは、5分ごとの処理が送り直す(OPS-035)。
    for (const notificationId of result.notificationIds) {
      await sendNotification(notificationId);
    }
  } catch (error) {
    console.error(
      "1時間ごとの処理に失敗した: 生産者の Stripe のアカウントの作り直し",
      error,
    );
    ok = false;
  }

  return Response.json({ ok }, { status: ok ? 200 : 500 });
}
