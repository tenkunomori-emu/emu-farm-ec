import type Stripe from "stripe";

// 生産者の Stripe のアカウントを作る(基本設計書の IF-009)。設定は、ADR-0009 の「1. 生産者のアカウントの設定」のとおり。
// データベースは書かない。作ったアカウントの ID を、頼んだ「生産者」に返す(SYS-046)。
//
// Idempotency-Key には、生産者の id を使う。Accounts v2 は、同じキーで30日以内に届いた求めを送り直しとして扱い、
// 前の求めが成功していれば同じアカウントを返す(ADR-0009 の「確認できた事実(2026-12-05 の追加、Issue #270)」)。
// 同じキーでは、最初と同じ中身の求めしか送れない(中身が違うと idempotency_error になる)。
// そのため、求めの中身は、生産者の id と、環境ごとに決まったサイトの URL だけから作る。
// 連絡先のメールアドレスと表示名は入れない。会員はメールアドレスを変えられ、同意の時点では店の名前もないためである。
// 代表者のメールアドレス、事業形態などは、生産者本人が登録の部品で入れる(IF-010)。

export type ProducerAccountInput = {
  producerId: string;
  // 生産者のページの URL(SCR-010)。ウェブサイトの項目に入れる。
  businessUrl: string;
};

export function producerAccountParams(
  input: ProducerAccountInput,
): Stripe.V2.Core.AccountCreateParams {
  return {
    dashboard: "none",
    identity: {
      country: "jp",
    },
    configuration: {
      merchant: {
        capabilities: {
          card_payments: { requested: true },
        },
      },
    },
    defaults: {
      currency: "jpy",
      profile: {
        business_url: input.businessUrl,
      },
      responsibilities: {
        fees_collector: "stripe",
        losses_collector: "stripe",
      },
    },
    metadata: { producer_id: input.producerId },
  };
}

// 作ったアカウントの ID を返す。Stripe の誤りは、そのまま投げる。
export async function createProducerAccount(
  stripe: Stripe,
  input: ProducerAccountInput,
): Promise<string> {
  const account = await stripe.v2.core.accounts.create(
    producerAccountParams(input),
    { idempotencyKey: input.producerId },
  );
  return account.id;
}
