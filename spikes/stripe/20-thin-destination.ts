// 確かめること(Issue #223):
// 1. v1 のリソースの知らせ(IF-049〜IF-052)を、thin の形(event_payload: thin、種類の名前は v1. で始まる)で受ける送信先を作れるか。
// 2. 1つの送信先で、プラットフォームのアカウントの範囲(@self)と、連結アカウントの範囲(@accounts)の両方を受けられるか。
//    受ける種類は、IF-049〜IF-052 の v1 の thin の種類と、IF-053 の v2 の種類である。
// 送信先の URL には、届いても何もしない URL を入れる(検証のサイトの URL と、保護を通るシークレットは使わない)。
// 届けようとした記録は、Stripe のダッシュボードの Workbench の「Webhook」で、送信先ごとに見られる。
// 署名の鍵は表示しない(確かめに要らないため)。確かめのあとは、delete で送信先を消す(Issue #223 の完了の条件)。
//   create: 送信先を作り、作れたときは、送信先の ID、範囲(events_from)、受ける種類を表示する。作れないときは、エラーを表示する。
//           範囲は、both(@self と @accounts)、self(@self だけ)、accounts(@accounts だけ)から選ぶ。省くと both。
//   list: サンドボックスにある送信先を、すべて表示する。
//   delete: 送信先を消す。
//
// 動かし方(spikes/stripe のフォルダーで)。.env の鍵は、開発のサンドボックスのものである。
// 検証のサンドボックスで動かすときは、README.md の「決まり」のとおり、鍵をファイルに保存せずに入れ、--env-file を付けずに動かす。
//   node --env-file=.env 20-thin-destination.ts create [both か self か accounts]
//   node --env-file=.env 20-thin-destination.ts list
//   node --env-file=.env 20-thin-destination.ts delete <送信先の ID>

import Stripe from "stripe";

const key = process.env.STRIPE_SECRET_KEY ?? "";
const [mode = "", arg = ""] = process.argv.slice(2);

// 届いても何もしない URL。Stripe は送信先の URL に HTTPS を求める。
const DESTINATION_URL = "https://example.com/emu-farm-ec-thin-check";

// IF-049〜IF-052 の v1 の thin の種類(公式ページ「Types of events」の名前)。
const V1_EVENTS = [
  "v1.checkout.session.completed",
  "v1.checkout.session.expired",
  "v1.payment_intent.amount_capturable_updated",
  "v1.payment_intent.succeeded",
  "v1.payment_intent.canceled",
  "v1.refund.created",
  "v1.refund.updated",
  "v1.refund.failed",
  "v1.charge.refunded",
  "v1.charge.dispute.created",
  "v1.charge.dispute.updated",
  "v1.charge.dispute.closed",
  "v1.charge.dispute.funds_withdrawn",
  "v1.charge.dispute.funds_reinstated",
];
// IF-053 の v2 の種類。
const V2_EVENTS = [
  "v2.core.account[configuration.merchant].capability_status_updated",
  "v2.core.account[requirements].updated",
  "v2.core.account[future_requirements].updated",
];

const SCOPES: Record<string, string[]> = {
  both: ["@self", "@accounts"],
  self: ["@self"],
  accounts: ["@accounts"],
};

if (!key.startsWith("sk_test_") && !key.startsWith("rk_test_")) {
  console.error("STRIPE_SECRET_KEY に、サンドボックスのシークレットキー(sk_test_ で始まるもの)か、制限付きのキー(rk_test_ で始まるもの)を入れてください。");
  process.exit(1);
}
const scopeName = arg === "" ? "both" : arg;
if (
  !(
    (mode === "create" && scopeName in SCOPES) ||
    mode === "list" ||
    (mode === "delete" && arg !== "")
  )
) {
  console.error("引数に、create(続けて both か self か accounts。省くと both)、list、delete(続けて送信先の ID。list で表示される id)のどれかを指定してください。");
  process.exit(1);
}

const stripe = new Stripe(key);

function printError(label: string, err: unknown) {
  const e = err as { type?: string; code?: string; message?: string; statusCode?: number };
  console.error(`${label}に失敗しました:`, e.statusCode, e.type, e.code, e.message);
}

function printDestination(d: Stripe.V2.Core.EventDestination) {
  console.log({
    id: d.id,
    status: d.status,
    event_payload: d.event_payload,
    events_from: d.events_from,
    enabled_events: d.enabled_events,
    created: d.created,
  });
}

console.log("API の版:", Stripe.API_VERSION);

if (mode === "create") {
  const eventsFrom = SCOPES[scopeName];
  console.log("作る送信先の範囲:", eventsFrom);
  try {
    const d = await stripe.v2.core.eventDestinations.create({
      name: `Issue 223 thin check (${scopeName})`,
      description: "Issue #223 の確かめ用。確かめのあとに消す。",
      type: "webhook_endpoint",
      event_payload: "thin",
      events_from: eventsFrom,
      enabled_events: [...V1_EVENTS, ...V2_EVENTS],
      webhook_endpoint: { url: DESTINATION_URL },
    });
    console.log("送信先を作れました。");
    printDestination(d);
  } catch (err) {
    printError("送信先の作成", err);
    process.exit(1);
  }
} else if (mode === "list") {
  try {
    let count = 0;
    for await (const d of stripe.v2.core.eventDestinations.list()) {
      printDestination(d);
      count += 1;
    }
    console.log(`送信先の数: ${count}`);
  } catch (err) {
    printError("送信先の一覧の取得", err);
    process.exit(1);
  }
} else {
  try {
    const before = await stripe.v2.core.eventDestinations.retrieve(arg);
    console.log("消す送信先:");
    printDestination(before);
    await stripe.v2.core.eventDestinations.del(arg);
    console.log("送信先を消しました。");
  } catch (err) {
    printError("送信先の削除", err);
    process.exit(1);
  }
}
