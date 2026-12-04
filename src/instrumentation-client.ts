import { initBotId } from "botid/client/core";

// Vercel の BotID のブラウザ側の設定(基本設計書の AUTH-042、AUTH-044)。
// ここに書いたパスへのリクエストにだけ、BotID が、人のブラウザかどうかを確かめるための値を付ける。
// サーバー側で確かめる入口(src/lib/bot-check.ts の isHumanRequest を呼ぶ入口)を足したら、そのページのパスを、ここにも足す。
// 足さないと、その入口は、どの送信も受け付けなくなる(Vercel の公式ページ「Get Started with BotID」)。
//
// 動かすのは、Vercel の上でビルドしたときだけにする。BotID は、確かめるための値を作るスクリプトを、
// Vercel が配るパスから読み込む。Vercel の上でない(ローカルと CI の、本番と同じビルド)と、スクリプトが読めず、
// 下のパスへの送信が、サーバーに届く前に失敗する。
// NEXT_PUBLIC_VERCEL_ENV は、Vercel がビルドのときに設定する値である(Vercel の公式ページ「Framework environment variables」)。
// 受け付けるかどうかを決めるのは、サーバー側(isHumanRequest)だけである。ここで動かさなかったときに、
// サーバー側が BotID で確かめる環境であれば、送信は受け付けられない(確かめを飛ばす道にはならない)。
if (process.env.NEXT_PUBLIC_VERCEL_ENV) {
  initBotId({
    protect: [
      // 会員の登録の申し込み(SCR-022。src/app/(shop)/signup/actions.ts)
      { path: "/signup", method: "POST" },
      // ログイン(SCR-024。src/app/(shop)/login/actions.ts)
      { path: "/login", method: "POST" },
      // 管理者のログイン(SCR-044。src/app/admin/login/actions.ts)
      { path: "/admin/login", method: "POST" },
      // パスワードの再設定の申し込み(SCR-026。src/app/password-reset/actions.ts)
      { path: "/password-reset", method: "POST" },
      // 2段階認証の確認(SCR-025。src/app/second-factor/actions.ts)
      { path: "/second-factor", method: "POST" },
      // 2段階認証の手段の、リンクを開いた画面でのパスワードと、最初の登録(SCR-028。src/app/second-factor/methods/actions.ts)
      { path: "/second-factor/methods", method: "POST" },
      // 生産者の招待の、新しいリンクを送らせる求め(SCR-032。src/app/(shop)/producer-invitation/actions.ts)。
      // 同意の送信も同じパスへの POST のため値が付くが、サーバー側で確かめるのは、新しいリンクを送らせる求めだけである。
      { path: "/producer-invitation", method: "POST" },
    ],
  });
}
