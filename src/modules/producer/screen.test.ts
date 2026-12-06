import { randomUUID } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import { createMember } from "../../../tests/support/account-fixtures";
import { createProducer } from "../../../tests/support/producer-fixtures";
import { createTestSupabase } from "../../../tests/support/supabase";

import {
  createProducerScreenSession,
  getProducerScreenState,
  type ProducerScreenDeps,
} from "./screen";

// 生産者の画面で使う、生産者の状態と、部品を使う許可(IF-020)を、ローカルの Supabase に接続し、
// 置き換えた Stripe の窓口で確かめる(TST-004、TST-014)。どのテストも、そのテストが作った記録だけを使う(TST-023)。

const db = createTestSupabase();

// Stripe のアカウントの ID は、表で重ならない決まりがある。記録を消さずに何度動かしても重ならないよう、テストごとに作る。
function accountId(): string {
  return `acct_${randomUUID().replaceAll("-", "")}`;
}

function deps(clientSecret = "accs_secret_1") {
  const gateway = {
    createProducerAccountSession: vi.fn().mockResolvedValue(clientSecret),
  };
  const createStripeGateway = vi.fn(() => gateway);
  const d: ProducerScreenDeps = { db, createStripeGateway };
  return { deps: d, gateway, createStripeGateway };
}

describe("getProducerScreenState", () => {
  it("生産者の役割がある会員には、生産者の id と、Stripe のアカウントの ID と、最後に読み直した状態を返す", async () => {
    const stripeAccountId = accountId();
    const producer = await createProducer(db, { stripeAccountId });

    await expect(
      getProducerScreenState({ db }, producer.memberId),
    ).resolves.toEqual({
      producerId: producer.producerId,
      stripeAccountId,
      requirementsDue: false,
      requirementsDeadline: null,
      paymentsEnabled: false,
    });
  });

  it("Stripe のアカウントがまだない生産者には、ID を null で返す(TRN-034 の下の注記)", async () => {
    const producer = await createProducer(db);

    const state = await getProducerScreenState({ db }, producer.memberId);

    expect(state?.stripeAccountId).toBeNull();
  });

  it("生産者の役割がない会員には、null を返す", async () => {
    const member = await createMember(db);

    await expect(
      getProducerScreenState({ db }, member.memberId),
    ).resolves.toBeNull();
  });

  it("生産者の役割が外れた生産者には、null を返す(TRN-041)", async () => {
    const producer = await createProducer(db, {
      stripeAccountId: accountId(),
      removed: true,
    });

    await expect(
      getProducerScreenState({ db }, producer.memberId),
    ).resolves.toBeNull();
  });
});

describe("createProducerScreenSession", () => {
  it("生産者の Stripe のアカウントに、指定した画面の許可を作り、client_secret を返す(IF-020)", async () => {
    const stripeAccountId = accountId();
    const producer = await createProducer(db, { stripeAccountId });
    const { deps: d, gateway } = deps();

    await expect(
      createProducerScreenSession(d, producer.memberId, "onboarding"),
    ).resolves.toEqual({ status: "created", clientSecret: "accs_secret_1" });
    expect(gateway.createProducerAccountSession).toHaveBeenCalledWith(
      stripeAccountId,
      "onboarding",
    );
  });

  it("生産者の役割がない会員には、Stripe を呼ばずに not_producer を返す", async () => {
    const member = await createMember(db);
    const { deps: d, createStripeGateway } = deps();

    await expect(
      createProducerScreenSession(d, member.memberId, "home"),
    ).resolves.toEqual({ status: "not_producer" });
    expect(createStripeGateway).not.toHaveBeenCalled();
  });

  it("生産者の役割が外れた生産者には、Stripe を呼ばずに not_producer を返す(IF-020)", async () => {
    const producer = await createProducer(db, {
      stripeAccountId: accountId(),
      removed: true,
    });
    const { deps: d, createStripeGateway } = deps();

    await expect(
      createProducerScreenSession(d, producer.memberId, "settings"),
    ).resolves.toEqual({ status: "not_producer" });
    expect(createStripeGateway).not.toHaveBeenCalled();
  });

  it("Stripe のアカウントがまだない生産者には、Stripe を呼ばずに no_stripe_account を返す", async () => {
    const producer = await createProducer(db);
    const { deps: d, createStripeGateway } = deps();

    await expect(
      createProducerScreenSession(d, producer.memberId, "onboarding"),
    ).resolves.toEqual({ status: "no_stripe_account" });
    expect(createStripeGateway).not.toHaveBeenCalled();
  });

  it("Stripe の誤りは、そのまま投げる(入口が、部品が読み込めないこととして扱う。IF-102)", async () => {
    const producer = await createProducer(db, {
      stripeAccountId: accountId(),
    });
    const error = new Error("Stripe の誤り");
    const d: ProducerScreenDeps = {
      db,
      createStripeGateway: () => ({
        createProducerAccountSession: vi.fn().mockRejectedValue(error),
      }),
    };

    await expect(
      createProducerScreenSession(d, producer.memberId, "home"),
    ).rejects.toBe(error);
  });
});
