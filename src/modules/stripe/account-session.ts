import type Stripe from "stripe";

// 生産者の画面に組み込む Stripe の部品を使う許可(Account Session)を作る(基本設計書の IF-020)。
// データベースは書かない。許可の client_secret を、頼んだ「生産者」に返す(SYS-046)。
//
// 許可は、1つのページに1つ作り、そのページで使う部品と、お知らせのバナー(IF-012。生産者の画面に、いつも置く)だけを入れる。
// どの部品を入れるかは、ここで画面ごとに決める。ブラウザーから部品の種類を受け取ると、ほかの画面の部品の許可を取れてしまうためである。
//
// 登録、アカウントの管理、お知らせのバナーは、銀行口座の入力(external_account_collection)を有効にする。
// 生産者は、銀行口座を、サイトの中の部品で登録し、直すためである(FR-010)。
// Stripe のログイン(disable_stripe_user_authentication)は指定しない。情報の収集を Stripe が受け持つ設定では、
// ログインを止められないためである(ADR-0009 の「4. 生産者の Stripe のログイン」)。

// 生産者の画面のうち、Stripe の部品を置くページ。
export type ProducerScreen =
  // 生産者の画面の入口(/producer)。お知らせのバナーだけを置く。
  | "home"
  // 受け取りの登録(/producer/onboarding。SCR-040)。登録の部品(IF-010)を置く。
  | "onboarding"
  // 受け取りの設定(/producer/settings。SCR-041)。アカウントの管理の部品(IF-011)と、書類の部品(IF-013)を置く。
  | "settings";

// ブラウザーから届いた画面の名前を確かめる。部品の許可の入口は、この確かめを通った名前だけを窓口に渡す。
export const PRODUCER_SCREENS: readonly ProducerScreen[] = [
  "home",
  "onboarding",
  "settings",
];

export function isProducerScreen(value: unknown): value is ProducerScreen {
  return (PRODUCER_SCREENS as readonly unknown[]).includes(value);
}

type Components = Stripe.AccountSessionCreateParams.Components;

const notificationBanner: Components["notification_banner"] = {
  enabled: true,
  features: { external_account_collection: true },
};

export function accountSessionComponents(screen: ProducerScreen): Components {
  switch (screen) {
    case "home":
      return { notification_banner: notificationBanner };
    case "onboarding":
      return {
        notification_banner: notificationBanner,
        account_onboarding: {
          enabled: true,
          features: { external_account_collection: true },
        },
      };
    case "settings":
      return {
        notification_banner: notificationBanner,
        account_management: {
          enabled: true,
          features: { external_account_collection: true },
        },
        documents: { enabled: true, features: {} },
      };
  }
}

// 許可を作り、その client_secret を返す。Stripe の誤りは、そのまま投げる。
export async function createAccountSession(
  stripe: Stripe,
  accountId: string,
  screen: ProducerScreen,
): Promise<string> {
  const session = await stripe.accountSessions.create({
    account: accountId,
    components: accountSessionComponents(screen),
  });
  return session.client_secret;
}
