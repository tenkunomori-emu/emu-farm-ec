import { initBotId } from "botid/client/core";

// Vercel の BotID のブラウザ側の設定(基本設計書の AUTH-042、AUTH-044)。
// ここに書いたパスへのリクエストにだけ、BotID が、人のブラウザかどうかを確かめるための値を付ける。
// サーバー側で確かめる入口(src/lib/bot-check.ts の isHumanRequest を呼ぶ入口)を足したら、そのページのパスを、ここにも足す。
// 足さないと、その入口は、どの送信も受け付けなくなる(Vercel の公式ページ「Get Started with BotID」)。
initBotId({
  protect: [
    // 会員の登録の申し込み(SCR-022。src/app/signup/actions.ts)
    { path: "/signup", method: "POST" },
  ],
});
