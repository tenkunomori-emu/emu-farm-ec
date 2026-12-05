// 確かめること(Issue #270。基本設計書の IF-009 で、生産者のアカウントを作る求めの形):
// 1. identity.entity_type を入れずに、「1. 生産者のアカウントの設定」(ADR-0009)のアカウントを作れるか。
//    作ったあと、登録の部品(embedded/onboarding-server.ts)で、個人か法人かを選べるかは、画面で確かめる。
// 2. 作るときに、ウェブサイトの項目(defaults.profile.business_url)を入れられるか。
// 3. 同じ Idempotency-Key で同じ求めを送り直すと、新しいアカウントができず、同じアカウントが返るか。
// display_name は入れない(同意の時点では、店の名前がまだないため)。
// Idempotency-Key には、生産者の id の代わりに、ここで作った UUID を使う。
//
// 動かし方(spikes/stripe のフォルダーで):
//   node --env-file=.env 18-account-create-options.ts
// ウェブサイトの URL を変えるときは、引数に付ける(付けないときは https://tenkunomori-emu.com/producers/<UUID>)。
//   node --env-file=.env 18-account-create-options.ts <URL>
// 作ったアカウントは、確かめが終わったら 17-close-account.ts で閉じる。

import Stripe from "stripe";
import { randomUUID } from "node:crypto";

const key = process.env.STRIPE_SECRET_KEY ?? "";
if (!key.startsWith("sk_test_")) {
  console.error("STRIPE_SECRET_KEY に、サンドボックスの鍵(sk_test_ で始まるもの)を入れてください。");
  process.exit(1);
}

const stripe = new Stripe(key);
const producerId = randomUUID();
const businessUrl = process.argv[2] ?? `https://tenkunomori-emu.com/producers/${producerId}`;

const params: Stripe.V2.Core.AccountCreateParams = {
  contact_email: "producer-spike-18@example.com",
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
      business_url: businessUrl,
    },
    responsibilities: {
      fees_collector: "stripe",
      losses_collector: "stripe",
    },
  },
  metadata: { purpose: "spike-18-account-create-options", producer_id: producerId },
  include: ["configuration.merchant", "defaults", "identity", "requirements"],
};

async function create(label: string) {
  try {
    const account = await stripe.v2.core.accounts.create(params, { idempotencyKey: producerId });
    console.log(`[${label}] アカウントの ID:`, account.id, "作成日時:", account.created);
    return account;
  } catch (err) {
    const e = err as { type?: string; code?: string; message?: string };
    console.error(`[${label}] 作れなかった:`, e.type, e.code, e.message);
    process.exit(1);
  }
}

console.log("API の版:", Stripe.API_VERSION);
console.log("Idempotency-Key(生産者の id の代わり):", producerId);
console.log("ウェブサイトに入れた URL:", businessUrl);

const first = await create("1回目");
const second = await create("2回目(同じキーで送り直し)");

console.log("--- 1. entity_type を入れずに作れたか");
console.log("identity:", JSON.stringify(first.identity, null, 2));
console.log("--- 2. ウェブサイトの項目");
console.log("defaults.profile:", JSON.stringify(first.defaults?.profile, null, 2));
console.log("--- 3. 送り直しで同じアカウントが返ったか");
console.log("同じ ID か:", first.id === second.id);
console.log("--- 設定と足りない項目");
console.log("ダッシュボード:", first.dashboard);
console.log("責任の分担:", JSON.stringify(first.defaults?.responsibilities, null, 2));
console.log("足りない項目:", JSON.stringify(first.requirements, null, 2));

const list = await stripe.v2.core.accounts.list({ limit: 10 });
const sameProducer = list.data.filter((a) => a.metadata?.producer_id === producerId);
console.log("--- 新しい順の10件のうち、この Idempotency-Key で作られたアカウントの数:", sameProducer.length);
