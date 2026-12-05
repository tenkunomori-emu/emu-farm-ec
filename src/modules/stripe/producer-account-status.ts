import type Stripe from "stripe";

// 生産者の Stripe のアカウントを読み直し、サイトが持つ状態の形にする(基本設計書の IF-043、IF-053、TRN-035、TRN-036、IF-083)。
// データベースは書かない。読んだ状態を、頼んだ「生産者」に返す(SYS-046)。
// 決め方は、ADR-0012 の「決定」の15のとおり。作った直後のアカウントを、方式検証のコード(spikes/stripe/03-account-status.ts)で
// 読んで決めた(ADR-0012 の「確認できた事実(2026-12-05 の追加、Issue #276)」)。

export type ProducerAccountStatus = {
  // 支払いの受け付け。カード決済が active のときだけ有効である(TRN-035、TRN-036)。
  paymentsEnabled: boolean;
  // 生産者の入力を待つ求めがあるか(今の求めと、これから必要になる情報の両方)。
  // Stripe の確認を待つ求め(awaiting_action_from が stripe)は数えない。生産者にできることがないためである。
  requirementsDue: boolean;
  // 求めの期限(ISO 8601)。生産者の入力を待つ求めの期限のうち、いちばん近いもの。時刻がないときは null。
  deadline: string | null;
  // 入金が有効か。Stripe が処理している間(pending)は null を返す。止まったとは数えず、前の値のままにするためである。
  payoutsEnabled: boolean | null;
};

type Requirements = {
  entries?: { awaiting_action_from: string }[];
  summary?: { minimum_deadline?: { time?: string | null } };
};

function hasUserEntries(requirements: Requirements | undefined): boolean {
  return (requirements?.entries ?? []).some(
    (entry) => entry.awaiting_action_from === "user",
  );
}

function earliest(times: (string | null | undefined)[]): string | null {
  let result: string | null = null;
  for (const time of times) {
    if (!time) {
      continue;
    }
    if (result === null || Date.parse(time) < Date.parse(result)) {
      result = time;
    }
  }
  return result;
}

export function producerAccountStatus(
  account: Stripe.V2.Core.Account,
): ProducerAccountStatus {
  const capabilities = account.configuration?.merchant?.capabilities;
  const payouts = capabilities?.stripe_balance?.payouts?.status;

  const current = account.requirements;
  const future = account.future_requirements;
  const currentDue = hasUserEntries(current);
  const futureDue = hasUserEntries(future);

  // 期限は、生産者の入力を待つ求めがある側からだけ取る。今の求めの期限は、要約の時刻だけにある(1件ごとの期限は状態だけ)。
  // これから必要になる情報の期限は、要約の時刻、なければ有効になる日時である。
  const deadline = earliest([
    currentDue ? current?.summary?.minimum_deadline?.time : null,
    futureDue
      ? (future?.summary?.minimum_deadline?.time ??
        future?.minimum_transition_date)
      : null,
  ]);

  return {
    paymentsEnabled: capabilities?.card_payments?.status === "active",
    requirementsDue: currentDue || futureDue,
    deadline,
    payoutsEnabled:
      payouts === "pending" ? null : payouts === "active" ? true : false,
  };
}

// 生産者の Stripe のアカウントを読み直す。Stripe の誤りは、そのまま投げる。
export async function readProducerAccountStatus(
  stripe: Stripe,
  accountId: string,
): Promise<ProducerAccountStatus> {
  const account = await stripe.v2.core.accounts.retrieve(accountId, {
    include: ["configuration.merchant", "requirements", "future_requirements"],
  });
  return producerAccountStatus(account);
}
