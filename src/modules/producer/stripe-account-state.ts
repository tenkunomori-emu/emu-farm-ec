import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";
import type { StripeGateway } from "@/modules/stripe";

// 生産者の Stripe のアカウントを読み直し、生産者(ENT-005)の状態を合わせる(基本設計書の IF-043、IF-044、IF-053、
// TRN-035、TRN-036、OPS-041)。Stripe を読むのは「Stripe の窓口」で、書くのは、データを持つ「生産者」である(SYS-046)。
// 呼ぶのは、Stripe の知らせの入口(IF-053)、1日1回の突き合わせ(OPS-041)、Stripe のアカウントの ID を記録したあと(IF-009)である。
//
// 同じ時に動いた処理が、古い状態で新しい状態を上書きしないよう、次の順に行う(基本設計書の「生産者のアカウント」の節の注記)。
//   1. 生産者の記録の版の番号を読む。
//   2. Stripe を読む。
//   3. 版の番号が 1 のままのときだけ書く(producer_sync_stripe_account)。変わっていれば、1 からやり直す。
// 最後に書く処理は、前の書き込みのあとに Stripe を読んだ処理になる。逆の順(Stripe を読んでから版を読む)では、
// 古い状態を読んだ処理が、新しい状態が書かれたあとの版を読み、上書きできてしまう。

type Db = SupabaseClient<Database>;

// 版の番号が変わっていたときに、やり直す回数の上限。超えたときは誤りとして投げ、Stripe の送り直しか、次の突き合わせに任せる(IF-045)。
export const SYNC_ATTEMPTS = 3;

// 1日1回の突き合わせで、1回に読み直す生産者の数の上限(OPS-031)。残りは、次の回に回す。
export const CHECK_LIMIT = 50;

export type StripeAccountStateDeps = {
  db: Db;
  // 窓口は、読み直す生産者がいるときにだけ作る。鍵の置き間違いのとき(OPS-010)は、作るときに投げる。
  createStripeGateway: () => Pick<StripeGateway, "readProducerAccountStatus">;
  newId: () => string;
};

// notified のときは、入口が、この id で知らせを送る(IF-105)。
export type SyncResult =
  | { outcome: "synced" }
  | { outcome: "notified"; notificationId: string }
  | { outcome: "not_found" };

// 生産者の Stripe のアカウントを読み直し、状態を合わせる。
// 生産者がないか、Stripe のアカウントの ID がないときは、not_found を返す。Stripe の誤りは、そのまま投げる。
export async function syncStripeAccountState(
  deps: StripeAccountStateDeps,
  producerId: string,
  gateway?: Pick<StripeGateway, "readProducerAccountStatus">,
): Promise<SyncResult> {
  let stripe = gateway;
  for (let attempt = 0; attempt < SYNC_ATTEMPTS; attempt += 1) {
    const { data: producer, error } = await deps.db
      .from("producers")
      .select("stripe_account_id, stripe_state_version")
      .eq("id", producerId)
      .maybeSingle();
    if (error) {
      throw error;
    }
    if (!producer?.stripe_account_id) {
      return { outcome: "not_found" };
    }

    stripe ??= deps.createStripeGateway();
    const status = await stripe.readProducerAccountStatus(
      producer.stripe_account_id,
    );

    const notificationId = deps.newId();
    const { data: outcome, error: syncError } = await deps.db.rpc(
      "producer_sync_stripe_account",
      {
        p_producer_id: producerId,
        p_expected_version: producer.stripe_state_version,
        p_payments_enabled: status.paymentsEnabled,
        p_requirements_due: status.requirementsDue,
        p_notification_id: notificationId,
        p_deadline: status.deadline ?? undefined,
        p_payouts_enabled: status.payoutsEnabled ?? undefined,
      },
    );
    if (syncError) {
      throw syncError;
    }
    switch (outcome) {
      case "synced":
        return { outcome: "synced" };
      case "notified":
        return { outcome: "notified", notificationId };
      case "not_found":
        return { outcome: "not_found" };
      case "conflict":
        // ほかの処理が先に書いた。記録と Stripe を読み直して、やり直す。
        continue;
      default:
        throw new Error(
          `生産者の Stripe のアカウントの状態を書けなかった(生産者 ${producerId}、結果 ${outcome})`,
        );
    }
  }
  throw new Error(
    `生産者の Stripe のアカウントの状態を、${SYNC_ATTEMPTS}回続けて書けなかった(生産者 ${producerId})`,
  );
}

// Stripe の知らせ(IF-053)が指すアカウントの生産者を読み直す。
// 生産者の記録にないアカウント(確かめ用の連結アカウントや、ID を記録する前に届いた知らせ)は、not_found を返す。
// ID を記録する前に届いた知らせの分は、ID を記録したあとの読み直しが拾う(IF-009)。
export async function syncStripeAccountStateByAccountId(
  deps: StripeAccountStateDeps,
  accountId: string,
): Promise<SyncResult> {
  const { data: producer, error } = await deps.db
    .from("producers")
    .select("id")
    .eq("stripe_account_id", accountId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!producer) {
    return { outcome: "not_found" };
  }
  return syncStripeAccountState(deps, producer.id);
}

export type CheckResult = {
  checked: number;
  failed: number;
  notificationIds: string[];
};

// 1日1回の突き合わせ(OPS-041、IF-047)。生産者の役割があり、Stripe のアカウントがある生産者を、読み直した日時の古い順に、
// 上限の数まで読み直す。1人が失敗しても、残りは続ける。
export async function checkStripeAccountStates(
  deps: StripeAccountStateDeps,
  limit: number = CHECK_LIMIT,
): Promise<CheckResult> {
  const { data: producerIds, error } = await deps.db.rpc(
    "producer_claim_stripe_account_checks",
    { p_limit: limit },
  );
  if (error) {
    throw error;
  }
  const result: CheckResult = { checked: 0, failed: 0, notificationIds: [] };
  if (producerIds.length === 0) {
    return result;
  }

  let gateway: Pick<StripeGateway, "readProducerAccountStatus">;
  try {
    gateway = deps.createStripeGateway();
  } catch (gatewayError) {
    console.error(
      "生産者の Stripe のアカウントを突き合わせられなかった: Stripe の窓口を作れない",
      gatewayError,
    );
    return { ...result, failed: producerIds.length };
  }

  for (const producerId of producerIds) {
    try {
      const synced = await syncStripeAccountState(deps, producerId, gateway);
      result.checked += 1;
      if (synced.outcome === "notified") {
        result.notificationIds.push(synced.notificationId);
      }
    } catch (syncError) {
      // ログには、生産者の id だけを出す。
      console.error(
        `生産者の Stripe のアカウントを突き合わせられなかった(生産者 ${producerId})`,
        syncError,
      );
      result.failed += 1;
    }
  }
  return result;
}
