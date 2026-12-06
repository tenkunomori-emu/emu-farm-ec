import type Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";

import {
  accountSessionComponents,
  createAccountSession,
  isProducerScreen,
} from "./account-session";

// 置き換えた Stripe で、部品を使う許可に入れる部品を確かめる(TST-014)。
function fakeStripe(create: ReturnType<typeof vi.fn>): Stripe {
  return { accountSessions: { create } } as unknown as Stripe;
}

const bannerOnly = {
  notification_banner: {
    enabled: true,
    features: { external_account_collection: true },
  },
};

describe("accountSessionComponents", () => {
  it("入口(/producer)には、お知らせのバナーだけを入れる(IF-012、IF-020)", () => {
    expect(accountSessionComponents("home")).toEqual(bannerOnly);
  });

  it("受け取りの登録(SCR-040)には、お知らせのバナーと登録の部品だけを入れ、銀行口座の入力を有効にする(IF-010、IF-020、FR-010)", () => {
    expect(accountSessionComponents("onboarding")).toEqual({
      ...bannerOnly,
      account_onboarding: {
        enabled: true,
        features: { external_account_collection: true },
      },
    });
  });

  it("受け取りの設定(SCR-041)には、お知らせのバナーと、アカウントの管理の部品と、書類の部品だけを入れる(IF-011、IF-013、IF-020)", () => {
    expect(accountSessionComponents("settings")).toEqual({
      ...bannerOnly,
      account_management: {
        enabled: true,
        features: { external_account_collection: true },
      },
      documents: { enabled: true, features: {} },
    });
  });

  it("どの画面でも、Stripe のログインを止める指定(disable_stripe_user_authentication)を入れない(ADR-0009 の「4. 生産者の Stripe のログイン」)", () => {
    for (const screen of ["home", "onboarding", "settings"] as const) {
      expect(JSON.stringify(accountSessionComponents(screen))).not.toContain(
        "disable_stripe_user_authentication",
      );
    }
  });
});

describe("createAccountSession", () => {
  it("指定した生産者のアカウントに、その画面の部品だけの許可を作り、client_secret を返す", async () => {
    const create = vi
      .fn()
      .mockResolvedValue({ client_secret: "accs_secret_1", expires_at: 1 });

    await expect(
      createAccountSession(fakeStripe(create), "acct_1", "onboarding"),
    ).resolves.toBe("accs_secret_1");

    expect(create).toHaveBeenCalledWith({
      account: "acct_1",
      components: accountSessionComponents("onboarding"),
    });
  });

  it("Stripe の誤りは、そのまま投げる", async () => {
    const error = new Error("Stripe の誤り");
    const create = vi.fn().mockRejectedValue(error);

    await expect(
      createAccountSession(fakeStripe(create), "acct_1", "home"),
    ).rejects.toBe(error);
  });
});

describe("isProducerScreen", () => {
  it.each(["home", "onboarding", "settings"])(
    "%s は、画面の名前として受け付ける",
    (value) => {
      expect(isProducerScreen(value)).toBe(true);
    },
  );

  it.each([
    "",
    "payouts",
    "account_onboarding",
    "HOME",
    null,
    undefined,
    1,
    {},
  ])(
    "%s は、受け付けない(ブラウザーから、ほかの部品の許可を取れないようにする。IF-020)",
    (value) => {
      expect(isProducerScreen(value)).toBe(false);
    },
  );
});
