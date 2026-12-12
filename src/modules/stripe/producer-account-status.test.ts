import type Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";

import {
  producerAccountStatus,
  readProducerAccountStatus,
} from "./producer-account-status";

// 置き換えた Stripe のアカウントで、求め、期限、支払いの受け付け、入金の決め方を確かめる(TST-014)。
// 時刻の入った期限は、サンドボックスでは起こせないため、ここで確かめる(ADR-0012 の「影響とリスク」)。

type Entry = { awaiting_action_from: "user" | "stripe" };

function account(options: {
  cardPayments?: string;
  payouts?: string;
  current?: Entry[];
  currentDeadline?: string | null;
  future?: Entry[];
  futureDeadline?: string | null;
  futureTransition?: string | null;
}): Stripe.V2.Core.Account {
  return {
    id: "acct_1",
    configuration: {
      merchant: {
        capabilities: {
          card_payments: options.cardPayments
            ? { status: options.cardPayments }
            : undefined,
          stripe_balance: options.payouts
            ? { payouts: { status: options.payouts } }
            : undefined,
        },
      },
    },
    requirements: {
      entries: options.current ?? [],
      summary:
        options.currentDeadline === undefined
          ? undefined
          : {
              minimum_deadline: {
                status: "currently_due",
                time: options.currentDeadline,
              },
            },
    },
    future_requirements: {
      entries: options.future ?? [],
      summary:
        options.futureDeadline === undefined
          ? undefined
          : {
              minimum_deadline: {
                status: "eventually_due",
                time: options.futureDeadline,
              },
            },
      minimum_transition_date: options.futureTransition ?? undefined,
    },
  } as unknown as Stripe.V2.Core.Account;
}

const user: Entry = { awaiting_action_from: "user" };
const stripe: Entry = { awaiting_action_from: "stripe" };

describe("producerAccountStatus", () => {
  it("作った直後のアカウント(生産者の入力を待つ求めがあり、期限の時刻がなく、カード決済と入金が restricted)は、求めがあり、期限なし、支払いの受け付けも入金も有効でない", () => {
    expect(
      producerAccountStatus(
        account({
          cardPayments: "restricted",
          payouts: "restricted",
          current: [user, user],
          currentDeadline: null,
        }),
      ),
    ).toEqual({
      paymentsEnabled: false,
      requirementsDue: true,
      deadline: null,
      payoutsEnabled: false,
    });
  });

  it("登録を終えたアカウント(求めがなく、カード決済と入金が active)は、支払いの受け付けと入金が有効", () => {
    expect(
      producerAccountStatus(
        account({ cardPayments: "active", payouts: "active" }),
      ),
    ).toEqual({
      paymentsEnabled: true,
      requirementsDue: false,
      deadline: null,
      payoutsEnabled: true,
    });
  });

  it("Stripe の確認を待つ求めだけのときは、求めがないとし、期限も取らない", () => {
    expect(
      producerAccountStatus(
        account({
          cardPayments: "active",
          payouts: "pending",
          current: [stripe],
          currentDeadline: "2027-01-20T00:00:00.000Z",
        }),
      ),
    ).toMatchObject({ requirementsDue: false, deadline: null });
  });

  it("入金が Stripe の処理中(pending)のときは、入金を null にする(止まったと数えない)", () => {
    expect(
      producerAccountStatus(account({ payouts: "pending" })).payoutsEnabled,
    ).toBeNull();
  });

  it.each(["restricted", "rejected", "unsupported"])(
    "入金が %s のときは、止まっているとする",
    (status) => {
      expect(
        producerAccountStatus(account({ payouts: status })).payoutsEnabled,
      ).toBe(false);
    },
  );

  it("カード決済と入金の状態がないときは、どちらも有効でないとする", () => {
    expect(producerAccountStatus(account({}))).toMatchObject({
      paymentsEnabled: false,
      payoutsEnabled: false,
    });
  });

  it("カード決済が pending のときは、支払いの受け付けを有効にしない", () => {
    expect(
      producerAccountStatus(account({ cardPayments: "pending" }))
        .paymentsEnabled,
    ).toBe(false);
  });

  it("今の求めの期限は、要約の時刻を使う", () => {
    expect(
      producerAccountStatus(
        account({
          current: [user],
          currentDeadline: "2027-01-20T00:00:00.000Z",
        }),
      ).deadline,
    ).toBe("2027-01-20T00:00:00.000Z");
  });

  it("これから必要になる情報だけに生産者の入力を待つ求めがあるときも、求めがあるとし、要約の時刻を期限にする", () => {
    expect(
      producerAccountStatus(
        account({
          future: [user],
          futureDeadline: "2027-03-01T00:00:00.000Z",
          futureTransition: "2027-04-01T00:00:00.000Z",
        }),
      ),
    ).toMatchObject({
      requirementsDue: true,
      deadline: "2027-03-01T00:00:00.000Z",
    });
  });

  it("これから必要になる情報の要約に時刻がないときは、有効になる日時を期限にする", () => {
    expect(
      producerAccountStatus(
        account({
          future: [user],
          futureDeadline: null,
          futureTransition: "2027-04-01T00:00:00.000Z",
        }),
      ).deadline,
    ).toBe("2027-04-01T00:00:00.000Z");
  });

  it("今の求めと、これから必要になる情報の両方に期限があるときは、近いほうを期限にする", () => {
    expect(
      producerAccountStatus(
        account({
          current: [user],
          currentDeadline: "2027-02-01T00:00:00.000Z",
          future: [user],
          futureDeadline: "2027-01-15T00:00:00.000Z",
        }),
      ).deadline,
    ).toBe("2027-01-15T00:00:00.000Z");
  });

  it("今の求めの期限のほうが近いときは、今の求めの期限にする(並びの後ろの期限を取らない)", () => {
    expect(
      producerAccountStatus(
        account({
          current: [user],
          currentDeadline: "2027-01-15T00:00:00.000Z",
          future: [user],
          futureDeadline: "2027-02-01T00:00:00.000Z",
        }),
      ).deadline,
    ).toBe("2027-01-15T00:00:00.000Z");
  });

  // Stripe は、値のない項目を返さないことがある。項目が欠けても誤りにせず、
  // 支払いの受け付けと入金を有効でないとし、期限を取らない(状態を書けなくなると、生産者が販売できないままになるため)。
  it.each([
    ["設定も求めもない", {}],
    ["設定に merchant がない", { configuration: {} }],
    [
      "入金の項目がない",
      { configuration: { merchant: { capabilities: { stripe_balance: {} } } } },
    ],
    ["今の求めに要約がない", { requirements: { entries: [user] } }],
    [
      "今の求めの要約に期限がない",
      { requirements: { entries: [user], summary: {} } },
    ],
    [
      "これから必要になる情報に要約も有効になる日時もない",
      { future_requirements: { entries: [user] } },
    ],
    [
      "これから必要になる情報の要約に期限がない",
      { future_requirements: { entries: [user], summary: {} } },
    ],
  ])("項目が欠けたアカウント(%s)も、誤りにせずに読む", (_, fields) => {
    const status = producerAccountStatus({
      id: "acct_1",
      ...fields,
    } as unknown as Stripe.V2.Core.Account);
    expect(status).toMatchObject({
      paymentsEnabled: false,
      deadline: null,
      payoutsEnabled: false,
    });
  });

  it("生産者の入力を待つ求めがない側の期限は、使わない", () => {
    expect(
      producerAccountStatus(
        account({
          current: [user],
          currentDeadline: "2027-02-01T00:00:00.000Z",
          future: [stripe],
          futureDeadline: "2027-01-15T00:00:00.000Z",
        }),
      ).deadline,
    ).toBe("2027-02-01T00:00:00.000Z");
  });
});

describe("readProducerAccountStatus", () => {
  it("カード決済と入金、今の求め、これから必要になる情報を含めて読む", async () => {
    const retrieve = vi
      .fn()
      .mockResolvedValue(account({ cardPayments: "active" }));
    const client = {
      v2: { core: { accounts: { retrieve } } },
    } as unknown as Stripe;

    await expect(readProducerAccountStatus(client, "acct_1")).resolves.toEqual(
      expect.objectContaining({ paymentsEnabled: true }),
    );
    expect(retrieve).toHaveBeenCalledWith("acct_1", {
      include: [
        "configuration.merchant",
        "requirements",
        "future_requirements",
      ],
    });
  });

  it("Stripe の誤りは、そのまま投げる", async () => {
    const error = new Error("stripe error");
    const client = {
      v2: {
        core: { accounts: { retrieve: vi.fn().mockRejectedValue(error) } },
      },
    } as unknown as Stripe;

    await expect(readProducerAccountStatus(client, "acct_1")).rejects.toBe(
      error,
    );
  });
});
