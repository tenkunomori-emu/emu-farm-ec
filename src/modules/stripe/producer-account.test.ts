import type Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";

import {
  createProducerAccount,
  producerAccountParams,
} from "./producer-account";

// 置き換えた Stripe で、送る中身と Idempotency-Key を確かめる(TST-014)。
function fakeStripe(create: ReturnType<typeof vi.fn>): Stripe {
  return { v2: { core: { accounts: { create } } } } as unknown as Stripe;
}

const input = {
  producerId: "30000000-0000-0000-0000-000000000001",
  businessUrl:
    "https://example.com/producers/30000000-0000-0000-0000-000000000001",
};

describe("createProducerAccount", () => {
  it("ダッシュボードなし、Stripe の手数料は生産者、マイナス残高の責任は Stripe の設定で作り、作ったアカウントの ID を返す(IF-009、FR-007〜FR-009)", async () => {
    const create = vi.fn().mockResolvedValue({ id: "acct_1" });

    await expect(
      createProducerAccount(fakeStripe(create), input),
    ).resolves.toBe("acct_1");

    const [params] = create.mock.calls[0];
    expect(params.dashboard).toBe("none");
    expect(params.identity).toEqual({ country: "jp" });
    expect(params.configuration.merchant.capabilities.card_payments).toEqual({
      requested: true,
    });
    expect(params.defaults.currency).toBe("jpy");
    expect(params.defaults.responsibilities).toEqual({
      fees_collector: "stripe",
      losses_collector: "stripe",
    });
    expect(params.defaults.profile.business_url).toBe(input.businessUrl);
    expect(params.metadata).toEqual({ producer_id: input.producerId });
  });

  it("Idempotency-Key に、生産者の id を使う", async () => {
    const create = vi.fn().mockResolvedValue({ id: "acct_1" });

    await createProducerAccount(fakeStripe(create), input);
    await createProducerAccount(fakeStripe(create), input);

    expect(create.mock.calls[0][1]).toEqual({
      idempotencyKey: input.producerId,
    });
    expect(create.mock.calls[1][1]).toEqual({
      idempotencyKey: input.producerId,
    });
  });

  it("同じ生産者には、何度作っても同じ中身の求めを送る(同じキーでは、同じ中身しか送れないため)", () => {
    expect(producerAccountParams(input)).toEqual(producerAccountParams(input));
  });

  it("連絡先のメールアドレス、表示名、事業形態は入れない", () => {
    const params = producerAccountParams(input);
    expect(params.contact_email).toBeUndefined();
    expect(params.display_name).toBeUndefined();
    expect(params.identity?.entity_type).toBeUndefined();
  });

  it("Stripe の誤りは、そのまま投げる", async () => {
    const error = new Error("stripe error");
    const create = vi.fn().mockRejectedValue(error);

    await expect(createProducerAccount(fakeStripe(create), input)).rejects.toBe(
      error,
    );
  });
});
