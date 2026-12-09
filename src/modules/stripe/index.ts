import "server-only";

import Stripe from "stripe";

import * as accountSession from "./account-session";
import {
  StripeBlockedError,
  type StripeEnvironment,
  stripeBlockedReason,
  stripePublishableKeyBlockedReason,
} from "./environment";
import * as eventNotification from "./event-notification";
import * as producerAccount from "./producer-account";
import * as producerAccountStatus from "./producer-account-status";
import * as producerIdentity from "./producer-identity";

// Stripe の窓口(基本設計書の SYS-042)。Stripe を呼ぶのは、この窓口だけである(SYS-046)。
// データベースは書かず、Stripe の返事を、頼んだモジュールに返す。
// 鍵の置き間違いがあるときは、Stripe を呼ばずに StripeBlockedError を投げる(OPS-010)。

export type { ProducerScreen } from "./account-session";
export { isProducerScreen } from "./account-session";
export { StripeBlockedError } from "./environment";
export type { StripeEventNotice } from "./event-notification";
export type { ProducerAccountInput } from "./producer-account";
export type { ProducerAccountStatus } from "./producer-account-status";
export type { ProducerIdentity } from "./producer-identity";

export type StripeGateway = {
  // 生産者の Stripe のアカウントを作り、その ID を返す(IF-009)。
  createProducerAccount(
    input: producerAccount.ProducerAccountInput,
  ): Promise<string>;
  // 生産者の Stripe のアカウントを読み直す(IF-043、IF-053)。
  readProducerAccountStatus(
    accountId: string,
  ): Promise<producerAccountStatus.ProducerAccountStatus>;
  // 生産者が Stripe に登録した情報のうち、特定商取引法に基づく表記に使う項目だけを読む(IF-110)。
  readProducerIdentity(
    accountId: string,
  ): Promise<producerIdentity.ProducerIdentity>;
  // 生産者の画面の、そのページで使う部品を使う許可を作り、client_secret を返す(IF-020)。
  createProducerAccountSession(
    accountId: string,
    screen: accountSession.ProducerScreen,
  ): Promise<string>;
  // Stripe の知らせの署名を確かめる(IF-042)。確かめられないときは、例外を投げる。
  parseEventNotification(
    payload: string,
    signature: string,
  ): eventNotification.StripeEventNotice;
};

// 窓口を作る。テストは、置き換えた Stripe と環境を渡す(TST-014、TST-039)。
// 知らせの署名の鍵(環境ごとに1つ。OPS-009)は、知らせを確かめるときにだけ使う。ないときは、確かめずに受け付けることはせず、
// StripeBlockedError を投げる(署名が合わないときの例外と分け、入口が、設定の誤りとして扱えるようにする)。
export function createStripeGateway(
  options: {
    env?: StripeEnvironment;
    client?: Stripe;
    webhookSecret?: string;
  } = {},
): StripeGateway {
  const env = options.env ?? {
    appEnv: process.env.APP_ENV,
    secretKey: process.env.STRIPE_SECRET_KEY,
  };
  const reason = stripeBlockedReason(env);
  if (reason) {
    throw new StripeBlockedError(reason);
  }
  const client = options.client ?? new Stripe(env.secretKey ?? "");
  const webhookSecret =
    "webhookSecret" in options
      ? options.webhookSecret
      : process.env.STRIPE_WEBHOOK_SECRET;
  return {
    createProducerAccount: (input) =>
      producerAccount.createProducerAccount(client, input),
    readProducerAccountStatus: (accountId) =>
      producerAccountStatus.readProducerAccountStatus(client, accountId),
    readProducerIdentity: (accountId) =>
      producerIdentity.readProducerIdentity(client, accountId),
    createProducerAccountSession: (accountId, screen) =>
      accountSession.createAccountSession(client, accountId, screen),
    parseEventNotification: (payload, signature) => {
      if (!webhookSecret) {
        throw new StripeBlockedError(
          "STRIPE_WEBHOOK_SECRET が設定されていません",
        );
      }
      return eventNotification.parseEventNotification(
        client,
        payload,
        signature,
        webhookSecret,
      );
    },
  };
}

// Stripe の部品をブラウザで読み込むための公開可能キーを返す(IF-010〜IF-013)。
// 鍵の置き間違いのときは、渡さずに StripeBlockedError を投げる(OPS-010)。
// ビルドのときに埋め込まず(NEXT_PUBLIC_ を付けない)、サーバーが画面に渡す。求めのたびに、この確かめを通すためである。
export function getStripePublishableKey(
  env: { appEnv: string | undefined; publishableKey: string | undefined } = {
    appEnv: process.env.APP_ENV,
    publishableKey: process.env.STRIPE_PUBLISHABLE_KEY,
  },
): string {
  const reason = stripePublishableKeyBlockedReason(env);
  if (reason) {
    throw new StripeBlockedError(reason);
  }
  return env.publishableKey ?? "";
}
