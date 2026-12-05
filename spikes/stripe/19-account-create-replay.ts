// 確かめること(Issue #270。基本設計書の IF-009 で、生産者のアカウントを作る求めの形を決める):
// 1. contact_email も display_name も入れずに、「1. 生産者のアカウントの設定」(ADR-0009)のアカウントを作れるか。
//    作れたときに、足りない項目が、18-account-create-options.ts(contact_email を入れて作った)と比べて変わるか。
// 2. 1 と同じ Idempotency-Key で、中身を変えて送り直すと、どうなるか。
//    2-a: contact_email を足して送る(作り直しを待つ間に、送る中身が増えた場合)。
//    2-b: ウェブサイト(defaults.profile.business_url)を変えて送る(作り直しを待つ間に、デプロイで URL の形が変わった場合)。
//    エラーになるか、新しいアカウントができるか、同じアカウントが返るか。同じアカウントが返るときは、変えた中身が入るか。
// どの段で失敗しても、次の段に進む。最後に、この Idempotency-Key で作られたアカウントの数と ID を表示する。
//
// 動かし方(spikes/stripe のフォルダーで):
//   node --env-file=.env 19-account-create-replay.ts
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
const businessUrl = `https://tenkunomori-emu.com/producers/${producerId}`;

// 本番で送る形(IF-009 の案)。contact_email と display_name を入れない。
const base: Stripe.V2.Core.AccountCreateParams = {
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
  metadata: { purpose: "spike-19-account-create-replay", producer_id: producerId },
  include: ["defaults", "requirements"],
};

async function create(label: string, params: Stripe.V2.Core.AccountCreateParams) {
  try {
    const account = await stripe.v2.core.accounts.create(params, { idempotencyKey: producerId });
    console.log(`[${label}] アカウントの ID:`, account.id, "作成日時:", account.created);
    console.log(`[${label}] contact_email:`, account.contact_email ?? null);
    console.log(`[${label}] business_url:`, account.defaults?.profile?.business_url ?? null);
    return account;
  } catch (err) {
    const e = err as { type?: string; code?: string; statusCode?: number; message?: string };
    console.log(`[${label}] エラー:`, e.type, e.code, e.statusCode, e.message);
    return null;
  }
}

console.log("API の版:", Stripe.API_VERSION);
console.log("Idempotency-Key(生産者の id の代わり):", producerId);

console.log("=== 1. contact_email も display_name も入れずに作る");
const first = await create("1", base);
if (first) {
  const descriptions = (first.requirements?.entries ?? []).map((entry) => entry.description);
  console.log("[1] 足りない項目の数:", descriptions.length);
  console.log("[1] 足りない項目:", descriptions.join(", "));
}

console.log("=== 2-a. 同じキーで、contact_email を足して送り直す");
const withEmail = await create("2-a", { ...base, contact_email: "producer-spike-19@example.com" });
if (first && withEmail) {
  console.log("[2-a] 1 と同じ ID か:", first.id === withEmail.id);
}

console.log("=== 2-b. 同じキーで、ウェブサイトを変えて送り直す");
const changedUrl = await create("2-b", {
  ...base,
  defaults: { ...base.defaults, profile: { business_url: `${businessUrl}?changed=1` } },
});
if (first && changedUrl) {
  console.log("[2-b] 1 と同じ ID か:", first.id === changedUrl.id);
}

if (first) {
  const stored = await stripe.v2.core.accounts.retrieve(first.id, { include: ["defaults"] });
  console.log("=== 最後に読み直した値");
  console.log("contact_email:", stored.contact_email ?? null);
  console.log("business_url:", stored.defaults?.profile?.business_url ?? null);
}

const list = await stripe.v2.core.accounts.list({ limit: 10 });
const sameProducer = list.data.filter((a) => a.metadata?.producer_id === producerId);
console.log("=== 新しい順の10件のうち、この Idempotency-Key で作られたアカウント:", sameProducer.length, "件");
for (const a of sameProducer) {
  console.log("  ", a.id, "作成日時:", a.created);
}
