// Stripe の知らせ(Webhook)の送信先を作る(基本設計書の IF-042、OPS-009)。
// 送信先は環境ごとに1つで、形は thin、範囲はプラットフォームのアカウント(@self)と連結アカウント(@accounts)の両方である
// (ADR-0012 の「決定」の13)。Stripe のダッシュボードでは、範囲を1つしか選べないため、API で作る
// (ADR-0012 の「確認できた事実(2026-12-05 の追加、Issue #276)」)。
//
// 使い方(リポジトリの直下で)。鍵と URL は、ファイルに保存せず、コマンドの行にも書かない(シェルの履歴に残るため)。
//   read -rs STRIPE_SECRET_KEY && export STRIPE_SECRET_KEY
//   read -rs STRIPE_WEBHOOK_URL && export STRIPE_WEBHOOK_URL
//   node scripts/create-stripe-event-destination.mjs create
//   node scripts/create-stripe-event-destination.mjs list
//   unset STRIPE_SECRET_KEY STRIPE_WEBHOOK_URL
//
// create: 送信先を作り、署名の鍵(whsec_ で始まる値)を1度だけ表示する。Stripe は、あとから鍵を返さない。
//         Webhook の送信先が1つでもあるときは、作らない(送信先は環境ごとに1つ)。
// list: サンドボックス(または本番)にある送信先を表示する。URL は、クエリ(保護を通るシークレット)を除いて表示する。

import Stripe from "stripe";

const key = process.env.STRIPE_SECRET_KEY ?? "";
const url = process.env.STRIPE_WEBHOOK_URL ?? "";
const mode = process.argv[2] ?? "";

// 基本設計書の IF-049〜IF-053 の種類。
const EVENTS = [
  // IF-049
  "v1.checkout.session.completed",
  "v1.checkout.session.expired",
  "v1.payment_intent.amount_capturable_updated",
  // IF-050
  "v1.payment_intent.succeeded",
  "v1.payment_intent.canceled",
  // IF-051
  "v1.refund.created",
  "v1.refund.updated",
  "v1.refund.failed",
  "v1.charge.refunded",
  // IF-052
  "v1.charge.dispute.created",
  "v1.charge.dispute.updated",
  "v1.charge.dispute.closed",
  "v1.charge.dispute.funds_withdrawn",
  "v1.charge.dispute.funds_reinstated",
  // IF-053
  "v2.core.account[configuration.merchant].capability_status_updated",
  "v2.core.account[requirements].updated",
  "v2.core.account[future_requirements].updated",
];
const WEBHOOK_PATH = "/api/webhooks/stripe";

if (!/^(sk|rk)_(test|live)_/.test(key)) {
  console.error(
    "STRIPE_SECRET_KEY に、シークレットキー(sk_ で始まるもの)か、制限付きのキー(rk_ で始まるもの)を入れてください。",
  );
  process.exit(1);
}
if (mode !== "create" && mode !== "list") {
  console.error("引数に、create か list を指定してください。");
  process.exit(1);
}

// 表示する URL から、クエリ(保護を通るシークレット)を除く。
function withoutQuery(value) {
  if (!value) {
    return value;
  }
  const parsed = new URL(value);
  return `${parsed.origin}${parsed.pathname}`;
}

function print(destination) {
  console.log({
    id: destination.id,
    status: destination.status,
    event_payload: destination.event_payload,
    events_from: destination.events_from,
    enabled_events: destination.enabled_events.length,
    url: withoutQuery(destination.webhook_endpoint?.url),
  });
}

const stripe = new Stripe(key);
console.log(
  "Stripe のアカウント:",
  key.includes("_live_") ? "本番" : "サンドボックス",
);

try {
  const existing = [];
  for await (const destination of stripe.v2.core.eventDestinations.list({
    include: ["webhook_endpoint.url"],
  })) {
    existing.push(destination);
  }

  if (mode === "list") {
    existing.forEach(print);
    console.log(`送信先の数: ${existing.length}`);
  } else {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      parsed = null;
    }
    if (parsed?.protocol !== "https:" || parsed.pathname !== WEBHOOK_PATH) {
      console.error(
        `STRIPE_WEBHOOK_URL に、https で始まり、パスが ${WEBHOOK_PATH} の URL を入れてください。`,
      );
      process.exit(1);
    }
    const webhooks = existing.filter(
      (destination) => destination.type === "webhook_endpoint",
    );
    if (webhooks.length > 0) {
      console.error(
        "Webhook の送信先が、すでにあります。作りません(送信先は環境ごとに1つ)。",
      );
      webhooks.forEach(print);
      process.exit(1);
    }

    const destination = await stripe.v2.core.eventDestinations.create({
      name: "emu-farm-ec",
      description: "Stripe の知らせの入口(基本設計書の IF-042)",
      type: "webhook_endpoint",
      event_payload: "thin",
      events_from: ["@self", "@accounts"],
      enabled_events: EVENTS,
      webhook_endpoint: { url },
      include: ["webhook_endpoint.signing_secret", "webhook_endpoint.url"],
    });
    console.log("送信先を作りました。");
    print(destination);
    console.log(
      "署名の鍵(Vercel の環境変数 STRIPE_WEBHOOK_SECRET に置く。ほかには貼らない。あとから表示できない):",
    );
    console.log(destination.webhook_endpoint?.signing_secret);
  }
} catch (err) {
  console.error(
    "Stripe の呼び出しに失敗しました:",
    err.type,
    err.code,
    err.message,
  );
  process.exit(1);
}
