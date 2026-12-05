import Stripe from "stripe";
import { describe, expect, it } from "vitest";

import { parseEventNotification } from "./event-notification";

// Stripe の知らせの署名の確かめ(IF-042)。署名は、テストの中で、テスト用の鍵で付ける(TST-019)。
// Stripe は呼ばない。

const webhookSecret = "whsec_test_secret";
const stripe = new Stripe("sk_test_dummy");

function signed(payload: string, secret: string = webhookSecret): string {
  return stripe.webhooks.generateTestHeaderString({ payload, secret });
}

const accountEvent = JSON.stringify({
  id: "evt_account",
  object: "v2.core.event",
  type: "v2.core.account[requirements].updated",
  created: "2026-12-05T12:00:00.000Z",
  livemode: false,
  related_object: {
    id: "acct_producer",
    type: "v2.core.account",
    url: "/v2/core/accounts/acct_producer",
  },
});

const paymentEvent = JSON.stringify({
  id: "evt_payment",
  object: "v2.core.event",
  type: "v1.payment_intent.succeeded",
  created: "2026-12-05T12:00:00.000Z",
  livemode: false,
  context: "acct_producer",
  related_object: {
    id: "pi_1",
    type: "payment_intent",
    url: "/v1/payment_intents/pi_1",
  },
});

describe("parseEventNotification", () => {
  it("生産者のアカウントの状態の知らせ(IF-053)は、指すもののアカウントの ID を返す", () => {
    expect(
      parseEventNotification(
        stripe,
        accountEvent,
        signed(accountEvent),
        webhookSecret,
      ),
    ).toEqual({
      id: "evt_account",
      type: "v2.core.account[requirements].updated",
      accountId: "acct_producer",
    });
  });

  it("生産者のアカウントで起きた出来事の知らせ(IF-049〜IF-052)は、context のアカウントの ID を返す", () => {
    expect(
      parseEventNotification(
        stripe,
        paymentEvent,
        signed(paymentEvent),
        webhookSecret,
      ),
    ).toEqual({
      id: "evt_payment",
      type: "v1.payment_intent.succeeded",
      accountId: "acct_producer",
    });
  });

  it("どの生産者のアカウントのものでもない知らせは、アカウントの ID を null にする", () => {
    const payload = JSON.stringify({
      id: "evt_platform",
      object: "v2.core.event",
      type: "v1.application_fee.created",
      created: "2026-12-05T12:00:00.000Z",
      livemode: false,
      related_object: {
        id: "fee_1",
        type: "application_fee",
        url: "/v1/application_fees/fee_1",
      },
    });
    expect(
      parseEventNotification(stripe, payload, signed(payload), webhookSecret)
        .accountId,
    ).toBeNull();
  });

  it("違う鍵で付けた署名は、受け付けない", () => {
    expect(() =>
      parseEventNotification(
        stripe,
        accountEvent,
        signed(accountEvent, "whsec_other"),
        webhookSecret,
      ),
    ).toThrow();
  });

  it("署名のあとに本文が変えられたときは、受け付けない", () => {
    const header = signed(accountEvent);
    const changed = accountEvent.replace("acct_producer", "acct_other");
    expect(() =>
      parseEventNotification(stripe, changed, header, webhookSecret),
    ).toThrow();
  });

  it("署名がないときは、受け付けない", () => {
    expect(() =>
      parseEventNotification(stripe, accountEvent, "", webhookSecret),
    ).toThrow();
  });
});
