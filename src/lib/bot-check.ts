import { checkBotId } from "botid/server";

// 人のブラウザからの送信かどうかを、利用者に見えない方法で確かめる(Vercel の BotID。基本設計書の AUTH-042、AUTH-044)。
// ログインせずに送れて、メールが出るリクエストと、ログインの入口が、処理の前に呼ぶ。
// 呼ぶ入口のパスは、ブラウザ側の設定(src/instrumentation-client.ts)にも足す。足さないと、BotID は確かめられない。
//
// BotID は、Vercel の上でだけ働く。ローカルと CI(APP_ENV が development で、Vercel の上でない)では、
// BotID を呼ばずに通す(TST-016)。そのほかの場合は、APP_ENV がないときも含めて、必ず確かめる。
// 設定を誤ったときに、確かめる側に倒すためである。検証と本番に、確かめを飛ばす設定は置かない(TST-010)。

export type BotCheckDeps = {
  appEnv: string | undefined;
  onVercel: boolean;
  checkBotId: () => Promise<{ isBot: boolean; isVerifiedBot: boolean }>;
};

function realDeps(): BotCheckDeps {
  return {
    appEnv: process.env.APP_ENV,
    // Vercel が、デプロイに自動で設定する値(Vercel の公式ページ「System environment variables」)。
    onVercel: process.env.VERCEL === "1",
    checkBotId: () => checkBotId(),
  };
}

// 人のブラウザからの送信と確かめられたときだけ、true を返す。
// 機械と判定されたとき、検索エンジンなどの名乗りが確かめられた機械のとき、確かめに失敗したときは、false を返す。
export async function isHumanRequest(
  deps: BotCheckDeps = realDeps(),
): Promise<boolean> {
  if (deps.appEnv === "development" && !deps.onVercel) {
    return true;
  }
  try {
    const result = await deps.checkBotId();
    return !result.isBot && !result.isVerifiedBot;
  } catch (error) {
    // 確かめられないときは、受け付けない。入力の中身は、ログに出さない。
    console.error("BotID の確認に失敗した", error);
    return false;
  }
}
