import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";
import type { StripeGateway } from "@/modules/stripe";

// 生産者の Stripe のアカウントを作り、その ID を生産者(ENT-005)に記録する(基本設計書の IF-009、TRN-034)。
// Stripe を呼ぶのは「Stripe の窓口」で、ID を記録するのは、データを持つ「生産者」である(SYS-046)。
// 同意の確定のあとに、同意した生産者のアカウントを作る。作れなかった生産者は、1時間ごとの処理が、上限の数まで選んで作り直す(OPS-031)。
// 同じ処理が重なって動いても、選ぶ関数が同じ生産者を二重に選ばない(OPS-032)。重なって同じ生産者に作っても、
// Stripe は同じ Idempotency-Key に同じアカウントを返し、記録の関数は ID が空のときだけ書くため、アカウントは1つになる。

type Db = SupabaseClient<Database>;

export const STRIPE_ACCOUNT_LIMIT = 20;

export type StripeAccountDeps = {
  db: Db;
  // 窓口は、作る生産者がいるときにだけ作る。鍵の置き間違いのとき(OPS-010)は、作るときに投げる。
  createStripeGateway: () => Pick<StripeGateway, "createProducerAccount">;
  siteUrl: string;
  appEnv: string | undefined;
};

export type StripeAccountResult = { created: number; failed: number };

// 生産者のページ(SCR-010)の URL。
export function producerPageUrl(siteUrl: string, producerId: string): string {
  return new URL(`/producers/${producerId}`, siteUrl).toString();
}

// 手元と CI(APP_ENV が development)で、ウェブサイトの項目に入れる、Stripe のテスト用の値。
// 手元と CI のサイトの URL(http://localhost:3000)は、Stripe が受け付けない(ADR-0009)。
export const DEVELOPMENT_BUSINESS_URL = "https://accessible.stripe.com";

// Stripe のアカウントのウェブサイトの項目に入れる値(IF-009)。検証と本番は、生産者のページの URL を入れる。
// 同じ環境の同じ生産者には、いつも同じ値になる(同じ Idempotency-Key では、同じ中身の求めしか送れないため)。
export function stripeBusinessUrl(
  appEnv: string | undefined,
  siteUrl: string,
  producerId: string,
): string {
  return appEnv === "development"
    ? DEVELOPMENT_BUSINESS_URL
    : producerPageUrl(siteUrl, producerId);
}

// producerId を渡したときは、その生産者だけを作る(同意の確定のあと)。渡さないときは、アカウントがない生産者を、
// 上限の数まで作る(1時間ごとの処理)。
export async function createPendingStripeAccounts(
  deps: StripeAccountDeps,
  options: { limit?: number; producerId?: string } = {},
): Promise<StripeAccountResult> {
  const { data: producerIds, error } = await deps.db.rpc(
    "producer_claim_pending_stripe_accounts",
    {
      p_limit: options.limit ?? STRIPE_ACCOUNT_LIMIT,
      p_producer_id: options.producerId,
    },
  );
  if (error) {
    throw error;
  }
  if (producerIds.length === 0) {
    return { created: 0, failed: 0 };
  }

  let gateway: Pick<StripeGateway, "createProducerAccount">;
  try {
    gateway = deps.createStripeGateway();
  } catch (gatewayError) {
    console.error(
      "生産者の Stripe のアカウントを作れなかった: Stripe の窓口を作れない",
      gatewayError,
    );
    return { created: 0, failed: producerIds.length };
  }

  let created = 0;
  let failed = 0;
  for (const producerId of producerIds) {
    if (await createOne(deps, gateway, producerId)) {
      created += 1;
    } else {
      failed += 1;
    }
  }
  return { created, failed };
}

async function createOne(
  deps: StripeAccountDeps,
  gateway: Pick<StripeGateway, "createProducerAccount">,
  producerId: string,
): Promise<boolean> {
  let accountId: string;
  try {
    accountId = await gateway.createProducerAccount({
      producerId,
      businessUrl: stripeBusinessUrl(deps.appEnv, deps.siteUrl, producerId),
    });
  } catch (stripeError) {
    // 作れなかった生産者は、次の回に作り直す。ログには、生産者の id だけを出す。
    console.error(
      `生産者の Stripe のアカウントを作れなかった(生産者 ${producerId})`,
      stripeError,
    );
    return false;
  }

  const { data: status, error } = await deps.db.rpc(
    "producer_record_stripe_account",
    { p_producer_id: producerId, p_account_id: accountId },
  );
  if (error) {
    // Stripe にはアカウントができている。次の回に、同じ Idempotency-Key で同じアカウントを受け取り、記録し直す。
    console.error(
      `生産者の Stripe のアカウントの ID を記録できなかった(生産者 ${producerId}、アカウント ${accountId})`,
      error,
    );
    return false;
  }
  switch (status) {
    case "recorded":
    case "already_recorded":
      return true;
    default:
      console.error(
        `生産者の Stripe のアカウントの ID を記録しなかった(生産者 ${producerId}、アカウント ${accountId}、結果 ${status})`,
      );
      return false;
  }
}
