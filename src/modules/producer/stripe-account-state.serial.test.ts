import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createTestNotificationDeps,
  fakeMailSender,
} from "../../../tests/support/notification";
import {
  bumpStripeStateVersion,
  createProducer,
  setStripeCheckedAt,
} from "../../../tests/support/producer-fixtures";
import {
  createTestSupabase,
  resetDatabase,
} from "../../../tests/support/supabase";
import { sendNotification } from "../notification/send";
import { StripeBlockedError } from "../stripe/environment";
import type { ProducerAccountStatus } from "../stripe/producer-account-status";

import {
  checkStripeAccountStates,
  type StripeAccountStateDeps,
  SYNC_ATTEMPTS,
  syncStripeAccountState,
  syncStripeAccountStateByAccountId,
} from "./stripe-account-state";

// 生産者の Stripe のアカウントを読み直し、状態を合わせること(IF-043、IF-044、IF-053、TRN-035、TRN-036、OPS-041)を、
// ローカルの Supabase に接続し、置き換えた Stripe の窓口で確かめる(TST-004、TST-014)。
// 知らせを送る条件そのものは、データベースのテスト(supabase/tests/database/producer_stripe_account_state.test.sql)で確かめる。
// 突き合わせは、Stripe のアカウントがある生産者をすべて選ぶため、ほかのテストと同時に動かさず(TST-023)、
// テストごとに記録を消してから始める。

const db = createTestSupabase();

// 作った直後のアカウント(ADR-0012 の「確認できた事実(2026-12-05 の追加、Issue #276)」の実物と同じ形)。
const justCreated: ProducerAccountStatus = {
  paymentsEnabled: false,
  requirementsDue: true,
  deadline: null,
  payoutsEnabled: false,
};

// 登録を終えたアカウント。
const onboarded: ProducerAccountStatus = {
  paymentsEnabled: true,
  requirementsDue: false,
  deadline: null,
  payoutsEnabled: true,
};

function fakeGateway(
  read: (accountId: string) => Promise<ProducerAccountStatus>,
) {
  return { readProducerAccountStatus: vi.fn(read) };
}

function deps(
  gateway: ReturnType<typeof fakeGateway>,
  createStripeGateway = vi.fn(() => gateway),
): StripeAccountStateDeps & {
  createStripeGateway: typeof createStripeGateway;
} {
  return { db, createStripeGateway, newId: () => crypto.randomUUID() };
}

async function stateOf(producerId: string) {
  const { data, error } = await db
    .from("producers")
    .select(
      "stripe_payments_enabled, stripe_requirements_due, stripe_payouts_enabled, stripe_state_version",
    )
    .eq("id", producerId)
    .single();
  if (error) {
    throw error;
  }
  return data;
}

beforeEach(async () => {
  await resetDatabase();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("syncStripeAccountState", () => {
  it("Stripe のアカウントがない生産者は、Stripe を読まずに not_found を返す", async () => {
    const producer = await createProducer(db);
    const gateway = fakeGateway(async () => justCreated);
    const d = deps(gateway);

    await expect(
      syncStripeAccountState(d, producer.producerId),
    ).resolves.toEqual({ outcome: "not_found" });
    expect(d.createStripeGateway).not.toHaveBeenCalled();
  });

  it("作った直後のアカウントを読み直すと、状態を書き、受け取りの登録を促す知らせを記録して、その id を返す(IF-083)", async () => {
    const producer = await createProducer(db, { stripeAccountId: "acct_p1" });
    const gateway = fakeGateway(async () => justCreated);

    const result = await syncStripeAccountState(
      deps(gateway),
      producer.producerId,
    );

    expect(result.outcome).toBe("notified");
    expect(gateway.readProducerAccountStatus).toHaveBeenCalledWith("acct_p1");
    expect(await stateOf(producer.producerId)).toMatchObject({
      stripe_payments_enabled: false,
      stripe_requirements_due: true,
      stripe_state_version: 1,
    });

    // 記録した知らせは、生産者の会員のメールアドレスに、記録したときの中身で届く(IF-057、IF-105)。
    const { mailSender, delivered } = fakeMailSender();
    const notificationDeps = createTestNotificationDeps(db, {
      mailSender,
      allowedRecipients: [producer.email],
    });
    if (result.outcome !== "notified") {
      throw new Error("知らせが記録されていない");
    }
    expect(
      await sendNotification(notificationDeps, result.notificationId),
    ).toBe("sent");
    expect(delivered).toHaveLength(1);
    expect(delivered[0].mail.to).toBe(producer.email);
    expect(delivered[0].mail.subject).toContain("情報の提出を求めています");
    expect(delivered[0].mail.text).toContain("注文できません");
  });

  it("送り直しでは、記録したあとに状態が変わっても、記録したときの中身で送る(IF-105)", async () => {
    const producer = await createProducer(db, { stripeAccountId: "acct_p1" });
    const first = await syncStripeAccountState(
      deps(fakeGateway(async () => justCreated)),
      producer.producerId,
    );
    await syncStripeAccountState(
      deps(fakeGateway(async () => onboarded)),
      producer.producerId,
    );
    if (first.outcome !== "notified") {
      throw new Error("知らせが記録されていない");
    }

    const { mailSender, delivered } = fakeMailSender();
    await sendNotification(
      createTestNotificationDeps(db, {
        mailSender,
        allowedRecipients: [producer.email],
      }),
      first.notificationId,
    );

    expect(delivered[0].mail.subject).toContain("情報の提出を求めています");
  });

  it("求めの期限を、生産者の記録に書く(ENT-005)", async () => {
    const producer = await createProducer(db, { stripeAccountId: "acct_p1" });
    const gateway = fakeGateway(async () => ({
      ...justCreated,
      deadline: "2027-01-15T00:00:00.000Z",
    }));

    await syncStripeAccountState(deps(gateway), producer.producerId);

    const { data, error } = await db
      .from("producers")
      .select("stripe_requirements_deadline")
      .eq("id", producer.producerId)
      .single();
    if (error) {
      throw error;
    }
    expect(Date.parse(data.stripe_requirements_deadline ?? "")).toBe(
      Date.parse("2027-01-15T00:00:00.000Z"),
    );
  });

  it("同じ状態を読み直したときは、知らせを記録しない(同じ知らせが2回以上届いたとき)", async () => {
    const producer = await createProducer(db, { stripeAccountId: "acct_p1" });
    const d = deps(fakeGateway(async () => justCreated));

    await syncStripeAccountState(d, producer.producerId);
    await expect(
      syncStripeAccountState(d, producer.producerId),
    ).resolves.toEqual({ outcome: "synced" });
  });

  it("Stripe を読んでいる間に、ほかの処理が先に書いたときは、記録と Stripe を読み直して書く(古い状態で上書きしない)", async () => {
    const producer = await createProducer(db, { stripeAccountId: "acct_p1" });
    let calls = 0;
    const gateway = fakeGateway(async () => {
      calls += 1;
      if (calls === 1) {
        // 1回目に読んだのは古い状態で、その間に、新しい状態を読んだほかの処理が書いた。
        await bumpStripeStateVersion(producer.producerId);
        return justCreated;
      }
      return onboarded;
    });

    await expect(
      syncStripeAccountState(deps(gateway), producer.producerId),
    ).resolves.toEqual({ outcome: "synced" });
    expect(gateway.readProducerAccountStatus).toHaveBeenCalledTimes(2);
    expect(await stateOf(producer.producerId)).toMatchObject({
      stripe_payments_enabled: true,
      stripe_payouts_enabled: true,
      stripe_state_version: 2,
    });
  });

  it(`${SYNC_ATTEMPTS}回続けてほかの処理が先に書いたときは、誤りを投げる(Stripe の送り直しか、次の突き合わせに任せる)`, async () => {
    const producer = await createProducer(db, { stripeAccountId: "acct_p1" });
    const gateway = fakeGateway(async () => {
      await bumpStripeStateVersion(producer.producerId);
      return justCreated;
    });

    await expect(
      syncStripeAccountState(deps(gateway), producer.producerId),
    ).rejects.toThrow();
    expect(gateway.readProducerAccountStatus).toHaveBeenCalledTimes(
      SYNC_ATTEMPTS,
    );
  });

  it("Stripe の誤りは、そのまま投げ、状態を書かない", async () => {
    const producer = await createProducer(db, { stripeAccountId: "acct_p1" });
    const error = new Error("stripe error");

    await expect(
      syncStripeAccountState(
        deps(
          fakeGateway(async () => {
            throw error;
          }),
        ),
        producer.producerId,
      ),
    ).rejects.toBe(error);
    expect((await stateOf(producer.producerId)).stripe_state_version).toBe(0);
  });
});

describe("syncStripeAccountStateByAccountId", () => {
  it("知らせが指すアカウントの生産者を読み直す", async () => {
    const producer = await createProducer(db, { stripeAccountId: "acct_p1" });

    await expect(
      syncStripeAccountStateByAccountId(
        deps(fakeGateway(async () => onboarded)),
        "acct_p1",
      ),
    ).resolves.toEqual({ outcome: "synced" });
    expect((await stateOf(producer.producerId)).stripe_payments_enabled).toBe(
      true,
    );
  });

  it("生産者の記録にないアカウントは、Stripe を読まずに not_found を返す(確かめ用の連結アカウント、ID を記録する前に届いた知らせ)", async () => {
    await createProducer(db, { stripeAccountId: "acct_p1" });
    const d = deps(fakeGateway(async () => onboarded));

    await expect(
      syncStripeAccountStateByAccountId(d, "acct_unknown"),
    ).resolves.toEqual({ outcome: "not_found" });
    expect(d.createStripeGateway).not.toHaveBeenCalled();
  });

  it("生産者の役割が外れた生産者のアカウントも、読み直す(ADR-0012 の「影響とリスク」)", async () => {
    await createProducer(db, { stripeAccountId: "acct_p1", removed: true });

    await expect(
      syncStripeAccountStateByAccountId(
        deps(fakeGateway(async () => justCreated)),
        "acct_p1",
      ),
    ).resolves.toMatchObject({ outcome: "notified" });
  });
});

describe("checkStripeAccountStates", () => {
  it("読み直す生産者がいないときは、Stripe の窓口を作らない", async () => {
    await createProducer(db);
    const d = deps(fakeGateway(async () => onboarded));

    await expect(checkStripeAccountStates(d)).resolves.toEqual({
      checked: 0,
      failed: 0,
      notificationIds: [],
    });
    expect(d.createStripeGateway).not.toHaveBeenCalled();
  });

  it("役割があり、Stripe のアカウントがある生産者を読み直し、記録した知らせの id を返す。役割が外れた生産者とアカウントがない生産者は読まない(IF-047)", async () => {
    const p1 = await createProducer(db, { stripeAccountId: "acct_p1" });
    await createProducer(db, { stripeAccountId: "acct_p2", removed: true });
    await createProducer(db);
    const gateway = fakeGateway(async () => justCreated);

    const result = await checkStripeAccountStates(deps(gateway));

    expect(result).toMatchObject({ checked: 1, failed: 0 });
    expect(result.notificationIds).toHaveLength(1);
    expect(gateway.readProducerAccountStatus.mock.calls).toEqual([["acct_p1"]]);
    expect((await stateOf(p1.producerId)).stripe_requirements_due).toBe(true);
  });

  it("1人が読めなくても、残りの生産者は読み直す", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await createProducer(db, { stripeAccountId: "acct_fail" });
    const ok = await createProducer(db, { stripeAccountId: "acct_ok" });
    const gateway = fakeGateway(async (accountId) => {
      if (accountId === "acct_fail") {
        throw new Error("stripe error");
      }
      return onboarded;
    });

    // 読み直した生産者は登録を終えていて、知らせを記録しないため、知らせの id は返さない。
    await expect(checkStripeAccountStates(deps(gateway))).resolves.toEqual({
      checked: 1,
      failed: 1,
      notificationIds: [],
    });
    expect((await stateOf(ok.producerId)).stripe_payments_enabled).toBe(true);
  });

  it("上限の数までしか読まず、読み直した日時の古い生産者を先に読む(OPS-031)", async () => {
    const older = await createProducer(db, { stripeAccountId: "acct_older" });
    const newer = await createProducer(db, { stripeAccountId: "acct_newer" });
    await setStripeCheckedAt(
      older.producerId,
      new Date(Date.now() - 2 * 86400000),
    );
    await setStripeCheckedAt(newer.producerId, new Date(Date.now() - 86400000));
    const gateway = fakeGateway(async () => onboarded);

    await checkStripeAccountStates(deps(gateway), 1);

    expect(gateway.readProducerAccountStatus.mock.calls).toEqual([
      ["acct_older"],
    ]);
  });

  it("鍵の置き間違いで窓口を作れないときは、Stripe を呼ばず、選んだ生産者を読めなかったと数える(OPS-010)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await createProducer(db, { stripeAccountId: "acct_p1" });
    const gateway = fakeGateway(async () => onboarded);
    const d = deps(
      gateway,
      vi.fn(() => {
        throw new StripeBlockedError("テスト");
      }),
    );

    await expect(checkStripeAccountStates(d)).resolves.toMatchObject({
      checked: 0,
      failed: 1,
    });
    expect(gateway.readProducerAccountStatus).not.toHaveBeenCalled();
  });
});
