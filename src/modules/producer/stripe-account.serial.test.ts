import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createProducer,
  setStripeAccountAttemptedAt,
} from "../../../tests/support/producer-fixtures";
import {
  createTestSupabase,
  resetDatabase,
} from "../../../tests/support/supabase";
import { StripeBlockedError } from "../stripe/environment";

import {
  createPendingStripeAccounts,
  DEVELOPMENT_BUSINESS_URL,
  producerPageUrl,
  type StripeAccountDeps,
  stripeBusinessUrl,
} from "./stripe-account";

// 生産者の Stripe のアカウントを作り、ID を記録すること(IF-009、TRN-034、OPS-030〜OPS-032)を、
// ローカルの Supabase に接続し、置き換えた Stripe の窓口で確かめる(TST-004、TST-014)。
// アカウントがない生産者をすべて選ぶため、ほかのテストと同時に動かさず(TST-023)、テストごとに記録を消してから始める。

const db = createTestSupabase();
const siteUrl = "https://example.com";

// 生産者ごとに、決まった ID を返す、置き換えた窓口。
function fakeGateway(fail: (producerId: string) => boolean = () => false) {
  const createProducerAccount = vi.fn(
    async (input: { producerId: string; businessUrl: string }) => {
      if (fail(input.producerId)) {
        throw new Error("stripe error");
      }
      return `acct_${input.producerId.replaceAll("-", "")}`;
    },
  );
  // ID を記録したあとの読み直し(議事録_2026_1205 の (6))では、作った直後のアカウントの状態を返す。
  const readProducerAccountStatus = vi.fn(async () => ({
    paymentsEnabled: false,
    requirementsDue: true,
    deadline: null,
    payoutsEnabled: false,
  }));
  return { createProducerAccount, readProducerAccountStatus };
}

function deps(
  gateway: ReturnType<typeof fakeGateway>,
  createStripeGateway = vi.fn(() => gateway),
): StripeAccountDeps & { createStripeGateway: typeof createStripeGateway } {
  return {
    db,
    siteUrl,
    appEnv: "staging",
    newId: () => crypto.randomUUID(),
    createStripeGateway,
  };
}

async function stripeAccountOf(producerId: string) {
  const { data, error } = await db
    .from("producers")
    .select("stripe_account_id, stripe_account_attempted_at")
    .eq("id", producerId)
    .single();
  if (error) {
    throw error;
  }
  return data;
}

function expectedAccountId(producerId: string): string {
  return `acct_${producerId.replaceAll("-", "")}`;
}

beforeEach(async () => {
  await resetDatabase();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("createPendingStripeAccounts", () => {
  it("アカウントがない生産者がいないときは、Stripe の窓口を作らない", async () => {
    await createProducer(db, { stripeAccountId: "acct_existing" });
    const gateway = fakeGateway();
    const d = deps(gateway);

    await expect(createPendingStripeAccounts(d)).resolves.toMatchObject({
      created: 0,
      failed: 0,
    });
    expect(d.createStripeGateway).not.toHaveBeenCalled();
  });

  it("アカウントがない生産者に、生産者のページの URL を入れて作り、ID を記録する(IF-009、FR-005)", async () => {
    const p1 = await createProducer(db);
    const p2 = await createProducer(db);
    const gateway = fakeGateway();

    await expect(
      createPendingStripeAccounts(deps(gateway)),
    ).resolves.toMatchObject({
      created: 2,
      failed: 0,
    });

    expect(gateway.createProducerAccount).toHaveBeenCalledWith({
      producerId: p1.producerId,
      businessUrl: `${siteUrl}/producers/${p1.producerId}`,
    });
    expect(gateway.createProducerAccount).toHaveBeenCalledWith({
      producerId: p2.producerId,
      businessUrl: `${siteUrl}/producers/${p2.producerId}`,
    });
    expect((await stripeAccountOf(p1.producerId)).stripe_account_id).toBe(
      expectedAccountId(p1.producerId),
    );
    expect((await stripeAccountOf(p2.producerId)).stripe_account_id).toBe(
      expectedAccountId(p2.producerId),
    );
  });

  it("ID を記録したあと、そのアカウントを読み直して状態を合わせ、記録した知らせの id を返す(議事録_2026_1205 の (6))", async () => {
    const producer = await createProducer(db);
    const gateway = fakeGateway();

    const result = await createPendingStripeAccounts(deps(gateway));

    expect(result).toMatchObject({ created: 1, failed: 0 });
    expect(result.notificationIds).toHaveLength(1);
    expect(gateway.readProducerAccountStatus).toHaveBeenCalledWith(
      expectedAccountId(producer.producerId),
    );
    const { data, error } = await db
      .from("producers")
      .select("stripe_requirements_due, stripe_state_version")
      .eq("id", producer.producerId)
      .single();
    if (error) {
      throw error;
    }
    expect(data).toEqual({
      stripe_requirements_due: true,
      stripe_state_version: 1,
    });
  });

  it("ID を記録したあとの読み直しに失敗しても、作れたと数え、知らせの id は返さない(次の知らせと突き合わせが拾う)", async () => {
    const producer = await createProducer(db);
    const gateway = fakeGateway();
    gateway.readProducerAccountStatus.mockRejectedValue(
      new Error("stripe error"),
    );

    await expect(createPendingStripeAccounts(deps(gateway))).resolves.toEqual({
      created: 1,
      failed: 0,
      notificationIds: [],
    });
    expect((await stripeAccountOf(producer.producerId)).stripe_account_id).toBe(
      expectedAccountId(producer.producerId),
    );
  });

  it("役割が外れた生産者と、アカウントがある生産者には作らない", async () => {
    const removed = await createProducer(db, { removed: true });
    await createProducer(db, { stripeAccountId: "acct_existing" });
    const gateway = fakeGateway();

    await expect(
      createPendingStripeAccounts(deps(gateway)),
    ).resolves.toMatchObject({
      created: 0,
      failed: 0,
    });
    expect(gateway.createProducerAccount).not.toHaveBeenCalled();
    expect((await stripeAccountOf(removed.producerId)).stripe_account_id).toBe(
      null,
    );
  });

  it("作れなかった生産者は ID を空のまま残し、5分を過ぎた次の回に作り直す(OPS-032)", async () => {
    const failing = await createProducer(db);
    const ok = await createProducer(db);
    let failOnce = true;
    const gateway = fakeGateway(
      (producerId) => producerId === failing.producerId && failOnce,
    );

    await expect(
      createPendingStripeAccounts(deps(gateway)),
    ).resolves.toMatchObject({
      created: 1,
      failed: 1,
    });
    expect((await stripeAccountOf(failing.producerId)).stripe_account_id).toBe(
      null,
    );
    expect((await stripeAccountOf(ok.producerId)).stripe_account_id).toBe(
      expectedAccountId(ok.producerId),
    );

    // 5分以内の回では、選ばない。
    failOnce = false;
    await expect(
      createPendingStripeAccounts(deps(gateway)),
    ).resolves.toMatchObject({
      created: 0,
      failed: 0,
    });

    await setStripeAccountAttemptedAt(
      failing.producerId,
      new Date(Date.now() - 6 * 60 * 1000),
    );
    await expect(
      createPendingStripeAccounts(deps(gateway)),
    ).resolves.toMatchObject({
      created: 1,
      failed: 0,
    });
    expect((await stripeAccountOf(failing.producerId)).stripe_account_id).toBe(
      expectedAccountId(failing.producerId),
    );
  });

  it("同じ生産者には、作り直しでも同じ URL を渡す(同じ Idempotency-Key では、同じ中身の求めしか送れないため)", async () => {
    const producer = await createProducer(db);
    let failOnce = true;
    const gateway = fakeGateway(() => {
      const fail = failOnce;
      failOnce = false;
      return fail;
    });

    await createPendingStripeAccounts(deps(gateway));
    await setStripeAccountAttemptedAt(producer.producerId, null);
    await createPendingStripeAccounts(deps(gateway));

    const inputs = gateway.createProducerAccount.mock.calls.map(
      ([input]) => input,
    );
    expect(inputs).toHaveLength(2);
    expect(inputs[1]).toEqual(inputs[0]);
  });

  it("鍵の置き間違いで窓口を作れないときは、Stripe を呼ばず、ID を空のまま残す(OPS-010)", async () => {
    const producer = await createProducer(db);
    const gateway = fakeGateway();
    const d = deps(
      gateway,
      vi.fn(() => {
        throw new StripeBlockedError("テスト");
      }),
    );

    await expect(createPendingStripeAccounts(d)).resolves.toMatchObject({
      created: 0,
      failed: 1,
    });
    expect(gateway.createProducerAccount).not.toHaveBeenCalled();
    expect((await stripeAccountOf(producer.producerId)).stripe_account_id).toBe(
      null,
    );
  });

  it("1回で扱う数に上限を置き、残りは次の回に回す(OPS-031)", async () => {
    await createProducer(db);
    await createProducer(db);
    await createProducer(db);
    const gateway = fakeGateway();

    await expect(
      createPendingStripeAccounts(deps(gateway), { limit: 2 }),
    ).resolves.toMatchObject({ created: 2, failed: 0 });
    await expect(
      createPendingStripeAccounts(deps(gateway), { limit: 2 }),
    ).resolves.toMatchObject({ created: 1, failed: 0 });
  });

  it("作れない生産者が残っても、一度も試していない生産者を先に作る", async () => {
    const stuck = await createProducer(db, {
      createdAt: new Date(Date.now() - 60 * 60 * 1000),
    });
    await setStripeAccountAttemptedAt(
      stuck.producerId,
      new Date(Date.now() - 60 * 60 * 1000),
    );
    const fresh = await createProducer(db);
    const gateway = fakeGateway();

    await createPendingStripeAccounts(deps(gateway), { limit: 1 });

    expect(gateway.createProducerAccount).toHaveBeenCalledTimes(1);
    expect(gateway.createProducerAccount).toHaveBeenCalledWith(
      expect.objectContaining({ producerId: fresh.producerId }),
    );
  });

  it("同じ処理が同時に2回動いても、同じ生産者を二重に扱わない(OPS-032、TST-029)", async () => {
    const producers = await Promise.all(
      Array.from({ length: 4 }, () => createProducer(db)),
    );
    const gateway = fakeGateway();

    const results = await Promise.all([
      createPendingStripeAccounts(deps(gateway)),
      createPendingStripeAccounts(deps(gateway)),
    ]);

    expect(results[0].created + results[1].created).toBe(4);
    expect(gateway.createProducerAccount).toHaveBeenCalledTimes(4);
    for (const producer of producers) {
      expect(
        (await stripeAccountOf(producer.producerId)).stripe_account_id,
      ).toBe(expectedAccountId(producer.producerId));
    }
  });
});

describe("createPendingStripeAccounts(生産者を指定したとき)", () => {
  it("同意の確定のあとは、同意した生産者だけを作る(ほかの生産者は、1時間ごとの処理に任せる)", async () => {
    const other = await createProducer(db);
    const target = await createProducer(db);
    const gateway = fakeGateway();

    await expect(
      createPendingStripeAccounts(deps(gateway), {
        producerId: target.producerId,
      }),
    ).resolves.toMatchObject({ created: 1, failed: 0 });

    expect(gateway.createProducerAccount).toHaveBeenCalledTimes(1);
    expect((await stripeAccountOf(target.producerId)).stripe_account_id).toBe(
      expectedAccountId(target.producerId),
    );
    expect((await stripeAccountOf(other.producerId)).stripe_account_id).toBe(
      null,
    );
  });
});

describe("stripeBusinessUrl", () => {
  it("検証と本番では、生産者のページの URL を入れる(IF-009)", () => {
    expect(stripeBusinessUrl("staging", "https://example.com", "p-1")).toBe(
      "https://example.com/producers/p-1",
    );
    expect(stripeBusinessUrl("production", "https://example.com", "p-1")).toBe(
      "https://example.com/producers/p-1",
    );
  });

  it("手元と CI では、Stripe のテスト用の値を入れる(手元のサイトの URL を、Stripe が受け付けないため)", () => {
    expect(
      stripeBusinessUrl("development", "http://localhost:3000", "p-1"),
    ).toBe(DEVELOPMENT_BUSINESS_URL);
  });
});

describe("producerPageUrl", () => {
  it("サイトの URL と生産者の id から、生産者のページの URL を作る(SCR-010)", () => {
    expect(producerPageUrl("https://example.com", "p-1")).toBe(
      "https://example.com/producers/p-1",
    );
    expect(producerPageUrl("https://example.com/", "p-1")).toBe(
      "https://example.com/producers/p-1",
    );
  });
});
