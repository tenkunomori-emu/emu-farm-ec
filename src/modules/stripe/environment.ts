// 鍵の置き間違いで、Stripe を呼ばないための確かめ(基本設計書の OPS-010)。
// どの環境かは APP_ENV(development、staging、production)で見分ける。VERCEL_ENV は、検証の環境でも production になるため使わない。
// 本番の環境では本番の鍵のときだけ、本番でない環境ではサンドボックスの鍵のときだけ呼ぶ。
// APP_ENV がないとき、決めた値でないとき、鍵がないときは、呼ばない。設定を誤ったときに、呼ばない側に倒すためである。
// 鍵の初めの文字で、本番の鍵かサンドボックスの鍵かを見分ける(Stripe の公式ページ「API keys」)。
// sk_ はシークレットキー、rk_ は制限付きのキーである。

export type StripeEnvironment = {
  appEnv: string | undefined;
  secretKey: string | undefined;
};

const LIVE_KEY_PREFIXES = ["sk_live_", "rk_live_"];
const TEST_KEY_PREFIXES = ["sk_test_", "rk_test_"];

// 呼んでよいときは null を、呼ばないときは理由を返す。理由に鍵の値は入れない。
export function stripeBlockedReason(env: StripeEnvironment): string | null {
  const key = env.secretKey ?? "";
  if (key === "") {
    return "STRIPE_SECRET_KEY が設定されていません";
  }
  const isLive = LIVE_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));
  const isTest = TEST_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));
  switch (env.appEnv) {
    case "production":
      return isLive ? null : "本番の環境に、本番の鍵が置かれていません";
    case "staging":
    case "development":
      return isTest
        ? null
        : "本番でない環境に、サンドボックスの鍵が置かれていません";
    default:
      return "APP_ENV が設定されていないか、決めた値ではありません";
  }
}

const LIVE_PUBLISHABLE_KEY_PREFIX = "pk_live_";
const TEST_PUBLISHABLE_KEY_PREFIX = "pk_test_";

// 公開可能キー(Stripe の部品をブラウザで読み込むときに使う。IF-010〜IF-013)の置き間違いの確かめ。
// シークレットキーと同じく、本番の環境では本番の鍵のときだけ、本番でない環境ではサンドボックスの鍵のときだけ使う。
// 渡してよいときは null を、渡さないときは理由を返す。理由に鍵の値は入れない。
export function stripePublishableKeyBlockedReason(env: {
  appEnv: string | undefined;
  publishableKey: string | undefined;
}): string | null {
  const key = env.publishableKey ?? "";
  if (key === "") {
    return "STRIPE_PUBLISHABLE_KEY が設定されていません";
  }
  switch (env.appEnv) {
    case "production":
      return key.startsWith(LIVE_PUBLISHABLE_KEY_PREFIX)
        ? null
        : "本番の環境に、本番の公開可能キーが置かれていません";
    case "staging":
    case "development":
      return key.startsWith(TEST_PUBLISHABLE_KEY_PREFIX)
        ? null
        : "本番でない環境に、サンドボックスの公開可能キーが置かれていません";
    default:
      return "APP_ENV が設定されていないか、決めた値ではありません";
  }
}

// Stripe を呼ばなかったことを示す誤り。呼んだ側は、ほかの誤りと同じく、失敗として扱う(作り直しの対象に残す)。
export class StripeBlockedError extends Error {
  constructor(reason: string) {
    super(`Stripe を呼ばなかった: ${reason}`);
    this.name = "StripeBlockedError";
  }
}
