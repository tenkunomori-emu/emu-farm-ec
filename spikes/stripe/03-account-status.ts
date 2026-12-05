// 確かめること:
// 生産者のアカウントの今の状態(カード決済と入金が使えるか、足りない項目、これから必要になる情報)。
// 入力画面での入力を終えたあとに動かし、支払いの受け付けが有効になったかを見る。
//
// 動かし方(spikes/stripe のフォルダーで)。.env の鍵は、開発のサンドボックスのものである。
// 検証のサンドボックスで動かすときは、README.md の「決まり」のとおり、鍵をファイルに保存せずに入れ、--env-file を付けずに動かす。
//   node --env-file=.env 03-account-status.ts <生産者のアカウントの ID>

import Stripe from "stripe";

const key = process.env.STRIPE_SECRET_KEY ?? "";
const accountId = process.argv[2] ?? "";

if (!key.startsWith("sk_test_")) {
  console.error("STRIPE_SECRET_KEY に、サンドボックスの鍵(sk_test_ で始まるもの)を入れてください。");
  process.exit(1);
}
if (!accountId.startsWith("acct_")) {
  console.error("生産者のアカウントの ID(acct_ で始まるもの)を、引数に付けてください。");
  process.exit(1);
}

const stripe = new Stripe(key);

try {
  const account = await stripe.v2.core.accounts.retrieve(accountId, {
    include: ["configuration.merchant", "defaults", "requirements", "future_requirements"],
  });
  const capabilities = account.configuration?.merchant?.capabilities;
  console.log("API の版:", Stripe.API_VERSION);
  console.log("アカウントの ID:", account.id);
  console.log("ダッシュボード:", account.dashboard);
  console.log("責任の分担:", JSON.stringify(account.defaults?.responsibilities));
  console.log("カード決済:", JSON.stringify(capabilities?.card_payments));
  console.log("入金:", JSON.stringify(capabilities?.stripe_balance?.payouts));
  // 生産者に知らせる求めと期限を、どの項目から決めるかを確かめる(Issue #276、IF-083)。
  // 1件ごとの期限(minimum_deadline)は状態だけで、時刻は要約(summary)にだけある。
  // 要約の期限に、Stripe の確認待ち(awaiting_action_from が stripe)の求めが含まれるかを、項目と並べて見る。
  const entries = account.requirements?.entries ?? [];
  console.log("求めの要約:", JSON.stringify(account.requirements?.summary));
  console.log("足りない項目の数:", entries.length);
  for (const entry of entries) {
    console.log("-", entry.description, "/", entry.awaiting_action_from, "/", entry.minimum_deadline?.status, "/", JSON.stringify(entry.impact));
  }
  // これから必要になる情報(ADR-0012 の「決定」の14)。
  const futureEntries = account.future_requirements?.entries ?? [];
  console.log("これから必要になる情報の要約:", JSON.stringify(account.future_requirements?.summary));
  console.log("これから必要になる情報が有効になる日時:", account.future_requirements?.minimum_transition_date);
  console.log("これから必要になる情報の数:", futureEntries.length);
  for (const entry of futureEntries) {
    console.log("-", entry.description, "/", entry.awaiting_action_from, "/", entry.minimum_deadline?.status, "/", JSON.stringify(entry.impact));
  }
} catch (err) {
  const e = err as { type?: string; code?: string; message?: string };
  console.error("読めなかった:", e.type, e.code, e.message);
  process.exit(1);
}
