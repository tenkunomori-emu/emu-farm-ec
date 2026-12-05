// 確かめること(Issue #223):
// 連結アカウントの直接の支払いで起きた出来事が、v1 の thin のイベント(IF-049〜IF-052)として記録されるか。
// 記録されたイベントの、指すもの(related_object)と連結アカウント(context)の値と、
// 指すものを読み直せるか(fetchRelatedObject)を表示する。
// 送信先(20-thin-destination.ts で作る)に届けようとしたかは、Stripe のダッシュボードの Workbench の「Webhook」で見る。
//
// 使う連結アカウントは、この確かめのために作り、確かめのあとに 17-close-account.ts で閉じる。
// 登録済みの検証の連結アカウント(TST-024)と、Issue #222 の確かめ用の連結アカウントは使わない。
// 支払いと不審請求で、残高と入金が変わるためである。
//
//   run: 連結アカウントで、次の出来事を起こしてから、15秒待ってイベントを表示する。
//     1. 利用可能な残高に直接入る支払い(20,000 円。pm_card_bypassPending)。不審請求で残高がマイナスにならないようにする。
//     2. 仮押さえ(3,000 円、アプリケーション手数料 450 円)、確定、1,000 円の返金。
//     3. 仮押さえ(3,000 円)の取り消し。
//     4. 返金が失敗するテスト用のカード(pm_card_refundFail)の支払いと、その返金。
//     5. 不審請求が起きるテスト用のカード(pm_card_createDispute)の支払い(3,000 円、手数料 450 円)。
//        不審請求が起きたら、勝つ反証資料(winning_evidence)を出す。
//     6. Checkout Session を作り、期限切れにする。
//   checkout: Checkout Session を1つ作り、支払いのページの URL を表示する。ブラウザーで開き、テスト用のカード
//     (4242 4242 4242 4242、期限は先の年月、CVC は任意の3桁)で支払うと、v1.checkout.session.completed が起きる。
//     支払いは、ブラウザーからしか送れないため、この出来事だけ、人が起こす。支払ったあと、events で見る。
//   events: 指定した日時(省くと30分前)から後のイベントを表示する。不審請求の結果など、あとから起きるイベントを見るときに使う。
//
// 動かし方(spikes/stripe のフォルダーで)。.env の鍵は、開発のサンドボックスのものである。
// 検証のサンドボックスで動かすときは、README.md の「決まり」のとおり、鍵をファイルに保存せずに入れ、--env-file を付けずに動かす。
//   node --env-file=.env 21-thin-events-v1.ts run <連結アカウントの ID>
//   node --env-file=.env 21-thin-events-v1.ts checkout <連結アカウントの ID>
//   node --env-file=.env 21-thin-events-v1.ts events <連結アカウントの ID> [ISO 8601 の日時]

import Stripe from "stripe";

const key = process.env.STRIPE_SECRET_KEY ?? "";
const [mode = "", accountId = "", since = ""] = process.argv.slice(2);

if (!key.startsWith("sk_test_") && !key.startsWith("rk_test_")) {
  console.error("STRIPE_SECRET_KEY に、サンドボックスのシークレットキー(sk_test_ で始まるもの)か、制限付きのキー(rk_test_ で始まるもの)を入れてください。");
  process.exit(1);
}
if (!["run", "checkout", "events"].includes(mode) || !accountId.startsWith("acct_") || (since !== "" && Number.isNaN(Date.parse(since)))) {
  console.error("引数に、run か checkout か events と、連結アカウントの ID(acct_ で始まるもの)を指定してください。events には、続けて ISO 8601 の日時を指定できます。");
  process.exit(1);
}

const stripe = new Stripe(key);
// v1 の支払いは、連結アカウントの上で作る(直接の支払い。ADR-0004)。
const onAccount = { stripeAccount: accountId };

function printError(label: string, err: unknown) {
  const e = err as { type?: string; code?: string; message?: string; statusCode?: number };
  console.error(`${label}に失敗しました:`, e.statusCode, e.type, e.code, e.message);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// 1つの出来事を起こす。失敗しても、ほかの出来事は続ける。
async function step(label: string, fn: () => Promise<string>) {
  try {
    console.log(`${label}: ${await fn()}`);
  } catch (err) {
    printError(label, err);
  }
}

async function makeEvents() {
  await step("1. 残高に直接入る支払い", async () => {
    const pi = await stripe.paymentIntents.create(
      { amount: 20000, currency: "jpy", payment_method: "pm_card_bypassPending", automatic_payment_methods: { enabled: true, allow_redirects: "never" }, confirm: true },
      onAccount,
    );
    return `${pi.id} ${pi.status}`;
  });

  await step("2. 仮押さえ、確定、一部の返金", async () => {
    const pi = await stripe.paymentIntents.create(
      { amount: 3000, currency: "jpy", application_fee_amount: 450, capture_method: "manual", payment_method: "pm_card_visa", automatic_payment_methods: { enabled: true, allow_redirects: "never" }, confirm: true },
      onAccount,
    );
    const captured = await stripe.paymentIntents.capture(pi.id, {}, onAccount);
    const refund = await stripe.refunds.create({ payment_intent: pi.id, amount: 1000 }, onAccount);
    return `${pi.id} ${captured.status}、返金 ${refund.id} ${refund.status}`;
  });

  await step("3. 仮押さえの取り消し", async () => {
    const pi = await stripe.paymentIntents.create(
      { amount: 3000, currency: "jpy", capture_method: "manual", payment_method: "pm_card_visa", automatic_payment_methods: { enabled: true, allow_redirects: "never" }, confirm: true },
      onAccount,
    );
    const canceled = await stripe.paymentIntents.cancel(pi.id, {}, onAccount);
    return `${pi.id} ${canceled.status}`;
  });

  await step("4. 返金の失敗", async () => {
    const pi = await stripe.paymentIntents.create(
      { amount: 3000, currency: "jpy", payment_method: "pm_card_refundFail", automatic_payment_methods: { enabled: true, allow_redirects: "never" }, confirm: true },
      onAccount,
    );
    const refund = await stripe.refunds.create({ payment_intent: pi.id }, onAccount);
    return `${pi.id} ${pi.status}、返金 ${refund.id} ${refund.status}(失敗は、あとから v1.refund.failed で届く)`;
  });

  await step("5. 不審請求と、勝つ反証資料", async () => {
    const pi = await stripe.paymentIntents.create(
      { amount: 3000, currency: "jpy", application_fee_amount: 450, payment_method: "pm_card_createDispute", automatic_payment_methods: { enabled: true, allow_redirects: "never" }, confirm: true },
      onAccount,
    );
    // 不審請求は、支払いのあとに Stripe が起こす。30秒まで待つ。
    for (let i = 0; i < 15; i += 1) {
      const disputes = await stripe.disputes.list({ payment_intent: pi.id }, onAccount);
      const dispute = disputes.data[0];
      if (dispute !== undefined) {
        const updated = await stripe.disputes.update(
          dispute.id,
          { evidence: { uncategorized_text: "winning_evidence" }, submit: true },
          onAccount,
        );
        return `${pi.id}、不審請求 ${dispute.id} ${updated.status}(結果は、あとから届く)`;
      }
      await sleep(2000);
    }
    return `${pi.id}、30秒待っても不審請求が起きなかった`;
  });

  await step("6. Checkout Session の期限切れ", async () => {
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        line_items: [{ quantity: 1, price_data: { currency: "jpy", unit_amount: 1000, product_data: { name: "Issue 223 thin check" } } }],
        success_url: "https://example.com/success",
        cancel_url: "https://example.com/cancel",
      },
      onAccount,
    );
    const expired = await stripe.checkout.sessions.expire(session.id, {}, onAccount);
    return `${session.id} ${expired.status}`;
  });
}

// v1 の thin のイベントを表示する。プラットフォームの範囲と、連結アカウントの範囲(stripeContext)の両方で読む。
async function printEvents(from: Date) {
  for (const [label, options] of [
    ["プラットフォームの範囲で読んだイベント", {}],
    ["連結アカウントの範囲(stripeContext)で読んだイベント", { stripeContext: accountId }],
  ] as const) {
    console.log(`\n=== ${label} ===`);
    try {
      const seen = new Set<string>();
      let count = 0;
      for await (const e of stripe.v2.core.events.list({ created: { gte: from.toISOString() } }, options)) {
        if (!e.type.startsWith("v1.")) {
          continue;
        }
        count += 1;
        // related_object は、v1 の thin のイベントにはあるが、型では種類ごとに分かれているため、形を決めて読む。
        const relatedObject = (e as { related_object?: unknown }).related_object;
        console.log(e.created, e.type, e.id, "context:", e.context, "related_object:", relatedObject);
        // 種類ごとに1件、イベントを読み直し、指すものを読む。
        if (!seen.has(e.type)) {
          seen.add(e.type);
          try {
            const full = await stripe.v2.core.events.retrieve(e.id, {}, e.context ? { stripeContext: e.context } : {});
            const fetchRelated = (full as { fetchRelatedObject?: () => Promise<unknown> }).fetchRelatedObject;
            if (fetchRelated === undefined) {
              console.log("    fetchRelatedObject がない");
              continue;
            }
            const related = (await fetchRelated.call(full)) as { id?: string; object?: string; status?: string } | null;
            console.log("    指すもの:", related?.object, related?.id, related?.status);
          } catch (err) {
            printError("    指すものの読み直し", err);
          }
        }
      }
      console.log(`v1 のイベントの数: ${count}`);
    } catch (err) {
      printError("イベントの一覧の取得", err);
    }
  }
}

console.log("API の版:", Stripe.API_VERSION);

if (mode === "run") {
  const start = new Date(Date.now() - 60_000);
  await makeEvents();
  console.log("\n15秒待ってから、イベントを表示します。");
  await sleep(15_000);
  await printEvents(start);
} else if (mode === "checkout") {
  try {
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        line_items: [{ quantity: 1, price_data: { currency: "jpy", unit_amount: 1000, product_data: { name: "Issue 223 thin check" } } }],
        payment_intent_data: { application_fee_amount: 150, capture_method: "manual" },
        success_url: "https://example.com/success",
        cancel_url: "https://example.com/cancel",
      },
      onAccount,
    );
    console.log("Checkout Session:", session.id);
    console.log("支払いのページ(ブラウザーで開く):");
    console.log(session.url);
  } catch (err) {
    printError("Checkout Session の作成", err);
    process.exit(1);
  }
} else {
  await printEvents(since === "" ? new Date(Date.now() - 30 * 60_000) : new Date(since));
}
