import "server-only";

import Stripe from "stripe";

import {
  StripeBlockedError,
  type StripeEnvironment,
  stripeBlockedReason,
} from "./environment";
import * as eventNotification from "./event-notification";
import * as producerAccount from "./producer-account";
import * as producerAccountStatus from "./producer-account-status";

// Stripe の窓口(基本設計書の SYS-042)。Stripe を呼ぶのは、この窓口だけである(SYS-046)。
// データベースは書かず、Stripe の返事を、頼んだモジュールに返す。
// 鍵の置き間違いがあるときは、Stripe を呼ばずに StripeBlockedError を投げる(OPS-010)。

export { StripeBlockedError } from "./environment";
export type { StripeEventNotice } from "./event-notification";
export type { ProducerAccountInput } from "./producer-account";
export type { ProducerAccountStatus } from "./producer-account-status";

export type StripeGateway = {
  // 生産者の Stripe のアカウントを作り、その ID を返す(IF-009)。
  createProducerAccount(
    input: producerAccount.ProducerAccountInput,
  ): Promise<string>;
  // 生産者の Stripe のアカウントを読み直す(IF-043、IF-053)。
  readProducerAccountStatus(
    accountId: string,
  ): Promise<producerAccountStatus.ProducerAccountStatus>;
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
