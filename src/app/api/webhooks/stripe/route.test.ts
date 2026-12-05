import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 入口は、署名を確かめ、知らせの種類で決まるモジュールを呼ぶだけである(SYS-050)。署名は、本物の Stripe の窓口で、
// テスト用の鍵で付けて確かめる(TST-019)。生産者のモジュールと知らせのモジュールは置き換え、Stripe は呼ばない。
// 読み直して状態を合わせる処理は、生産者のモジュールのテストで確かめる。

const producerMocks = vi.hoisted(() => ({
  syncProducerStripeAccountByAccountId: vi.fn(),
}));
const notificationMocks = vi.hoisted(() => ({
  sendNotification: vi.fn(),
}));

// 入口が読み込む「Stripe の窓口」(src/modules/stripe/index.ts)は、サーバーだけで読み込む印(server-only)を持つ。
// 署名は本物の窓口で確かめるため、窓口は置き換えず、印だけを外す。
vi.mock("server-only", () => ({}));
vi.mock("@/modules/producer", () => producerMocks);
vi.mock("@/modules/notification", () => notificationMocks);

import { POST } from "./route";

const webhookSecret = "whsec_test_secret";
const signer = new Stripe("sk_test_dummy");

function event(type: string, fields: Record<string, unknown>): string {
  return JSON.stringify({
    id: "evt_1",
    object: "v2.core.event",
    type,
    created: "2026-12-05T12:00:00.000Z",
    livemode: false,
    ...fields,
  });
}

const accountEvent = event("v2.core.account[requirements].updated", {
  related_object: {
    id: "acct_producer",
    type: "v2.core.account",
    url: "/v2/core/accounts/acct_producer",
  },
});

function request(payload: string, secret: string = webhookSecret): Request {
  return new Request("http://localhost/api/webhooks/stripe", {
    method: "POST",
    headers: {
      "stripe-signature": signer.webhooks.generateTestHeaderString({
        payload,
        secret,
      }),
    },
    body: payload,
  });
}

beforeEach(() => {
  vi.stubEnv("APP_ENV", "development");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_dummy");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", webhookSecret);
  producerMocks.syncProducerStripeAccountByAccountId.mockResolvedValue({
    outcome: "synced",
  });
  notificationMocks.sendNotification.mockResolvedValue("sent");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe("Stripe の知らせの入口", () => {
  it("署名が合わない知らせは、400 を返し、何もしない(IF-042)", async () => {
    const response = await POST(request(accountEvent, "whsec_other"));

    expect(response.status).toBe(400);
    expect(
      producerMocks.syncProducerStripeAccountByAccountId,
    ).not.toHaveBeenCalled();
  });

  it("署名のない知らせは、400 を返す", async () => {
    const response = await POST(
      new Request("http://localhost/api/webhooks/stripe", {
        method: "POST",
        body: accountEvent,
      }),
    );

    expect(response.status).toBe(400);
  });

  it("署名の鍵が置かれていないときは、確かめずに受け付けることはせず、500 を返す(OPS-009)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");

    const response = await POST(request(accountEvent));

    expect(response.status).toBe(500);
    expect(
      producerMocks.syncProducerStripeAccountByAccountId,
    ).not.toHaveBeenCalled();
  });

  it("鍵の置き間違いのときは、500 を返す(OPS-010)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_dummy");

    const response = await POST(request(accountEvent));

    expect(response.status).toBe(500);
  });

  it.each([
    "v2.core.account[configuration.merchant].capability_status_updated",
    "v2.core.account[requirements].updated",
    "v2.core.account[future_requirements].updated",
  ])(
    "生産者のアカウントの状態の知らせ(%s)は、指すアカウントの生産者を読み直す(IF-053)",
    async (type) => {
      const payload = event(type, {
        related_object: {
          id: "acct_producer",
          type: "v2.core.account",
          url: "/v2/core/accounts/acct_producer",
        },
      });

      const response = await POST(request(payload));

      expect(response.status).toBe(200);
      expect(
        producerMocks.syncProducerStripeAccountByAccountId,
      ).toHaveBeenCalledWith("acct_producer");
      expect(notificationMocks.sendNotification).not.toHaveBeenCalled();
    },
  );

  it("読み直して知らせを記録したときは、その知らせを送ってから、受け取ったと返す(IF-083、IF-045)", async () => {
    producerMocks.syncProducerStripeAccountByAccountId.mockResolvedValue({
      outcome: "notified",
      notificationId: "n1",
    });

    const response = await POST(request(accountEvent));

    expect(response.status).toBe(200);
    expect(notificationMocks.sendNotification).toHaveBeenCalledWith("n1");
  });

  it("生産者の記録にないアカウントの知らせは、受け取ったと返す(送り直させない)", async () => {
    producerMocks.syncProducerStripeAccountByAccountId.mockResolvedValue({
      outcome: "not_found",
    });

    const response = await POST(request(accountEvent));

    expect(response.status).toBe(200);
  });

  it("読み直しに失敗したときは、500 を返す(Stripe が送り直す。IF-045)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    producerMocks.syncProducerStripeAccountByAccountId.mockRejectedValue(
      new Error("stripe error"),
    );

    const response = await POST(request(accountEvent));

    expect(response.status).toBe(500);
  });

  it.each([
    "v1.checkout.session.completed",
    "v1.payment_intent.succeeded",
    "v1.refund.created",
    "v1.charge.dispute.created",
  ])(
    "扱う機能がまだない知らせ(%s)は、受け取ったと返し、何もしない(IF-049〜IF-052)",
    async (type) => {
      const payload = event(type, {
        context: "acct_producer",
        related_object: {
          id: "obj_1",
          type: "object",
          url: "/v1/objects/obj_1",
        },
      });

      const response = await POST(request(payload));

      expect(response.status).toBe(200);
      expect(
        producerMocks.syncProducerStripeAccountByAccountId,
      ).not.toHaveBeenCalled();
    },
  );
});
