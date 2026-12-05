import "server-only";

import Stripe from "stripe";

import {
  StripeBlockedError,
  type StripeEnvironment,
  stripeBlockedReason,
} from "./environment";
import * as producerAccount from "./producer-account";

// Stripe の窓口(基本設計書の SYS-042)。Stripe を呼ぶのは、この窓口だけである(SYS-046)。
// データベースは書かず、Stripe の返事を、頼んだモジュールに返す。
// 鍵の置き間違いがあるときは、Stripe を呼ばずに StripeBlockedError を投げる(OPS-010)。

export { StripeBlockedError } from "./environment";
export type { ProducerAccountInput } from "./producer-account";

export type StripeGateway = {
  // 生産者の Stripe のアカウントを作り、その ID を返す(IF-009)。
  createProducerAccount(
    input: producerAccount.ProducerAccountInput,
  ): Promise<string>;
};

// 窓口を作る。テストは、置き換えた Stripe と環境を渡す(TST-014、TST-039)。
export function createStripeGateway(
  options: {
    env?: StripeEnvironment;
    client?: Stripe;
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
  return {
    createProducerAccount: (input) =>
      producerAccount.createProducerAccount(client, input),
  };
}
