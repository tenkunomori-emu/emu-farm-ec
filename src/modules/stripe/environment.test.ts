import { describe, expect, it } from "vitest";

import { stripeBlockedReason } from "./environment";

// 鍵の置き間違いで Stripe を呼ばないこと(OPS-010)。本番の鍵はテストに置かないため、鍵の形だけを変えて確かめる(TST-041)。
describe("stripeBlockedReason", () => {
  it.each([
    ["production", "sk_live_x"],
    ["production", "rk_live_x"],
    ["staging", "sk_test_x"],
    ["staging", "rk_test_x"],
    ["development", "sk_test_x"],
    ["development", "rk_test_x"],
  ])("APP_ENV が %s で、鍵が %s の形なら、呼ぶ", (appEnv, secretKey) => {
    expect(stripeBlockedReason({ appEnv, secretKey })).toBeNull();
  });

  it.each([
    ["production", "sk_test_x"],
    ["production", "rk_test_x"],
  ])(
    "本番の環境に、サンドボックスの鍵(%s、%s)が置かれているときは、呼ばない",
    (appEnv, secretKey) => {
      expect(stripeBlockedReason({ appEnv, secretKey })).not.toBeNull();
    },
  );

  it.each([
    ["staging", "sk_live_x"],
    ["staging", "rk_live_x"],
    ["development", "sk_live_x"],
    ["development", "rk_live_x"],
  ])(
    "本番でない環境(%s)に、本番の鍵(%s)が置かれているときは、呼ばない",
    (appEnv, secretKey) => {
      expect(stripeBlockedReason({ appEnv, secretKey })).not.toBeNull();
    },
  );

  it.each([undefined, "", "prod", "Production", "test"])(
    "APP_ENV が %s のときは、呼ばない",
    (appEnv) => {
      expect(
        stripeBlockedReason({ appEnv, secretKey: "sk_test_x" }),
      ).not.toBeNull();
      expect(
        stripeBlockedReason({ appEnv, secretKey: "sk_live_x" }),
      ).not.toBeNull();
    },
  );

  it.each([undefined, "", "ci-dummy-stripe-secret-key", "pk_test_x"])(
    "鍵が %s のときは、呼ばない",
    (secretKey) => {
      expect(
        stripeBlockedReason({ appEnv: "development", secretKey }),
      ).not.toBeNull();
      expect(
        stripeBlockedReason({ appEnv: "production", secretKey }),
      ).not.toBeNull();
    },
  );

  it("理由に、鍵の値を入れない", () => {
    const secretKey = "sk_live_secret_value";
    expect(stripeBlockedReason({ appEnv: "staging", secretKey })).not.toContain(
      secretKey,
    );
  });
});
