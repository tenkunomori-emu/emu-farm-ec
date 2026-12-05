import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/webhooks/stripe/route";

import { createProducer, type Producer } from "../support/producer-fixtures";
import { createTestSupabase, openTestDatabase } from "../support/supabase";

// Stripe の知らせを、テストの鍵で署名を付けて入口に渡し、生産者のアカウントを Stripe から読み直して、
// 状態を書くまでを確かめる(基本設計書の TST-019。入口の処理(SYS-050)を含めて、テストの中から直接呼ぶ)。
// 知らせは合図だけで、読み直す中身は、サンドボックスのテスト用の連結アカウント(TST-024)の本物である。
// 入口とモジュールの間で、知らせの形(related_object)と、アカウントの読み取りの形がずれていないことを、ここで確かめる。
// メールは送らない(知らせのモジュールを置き換える)。

// 入口が読み込む「Stripe の窓口」と「生産者」は、サーバーだけで読み込む印(server-only)を持つ。
// テストはサーバーとして動かすため、印だけを置き換える。
vi.mock("server-only", () => ({}));
const notificationMocks = vi.hoisted(() => ({
  sendNotification: vi.fn(),
}));
vi.mock("@/modules/notification", () => notificationMocks);

const db = createTestSupabase();
const webhookSecret = "whsec_integration_test";
const accountId = process.env.STRIPE_TEST_CONNECTED_ACCOUNT_ID ?? "";
let producer: Producer | undefined;

beforeEach(() => {
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", webhookSecret);
  notificationMocks.sendNotification.mockResolvedValue("sent");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  // テスト用の連結アカウントの ID は、生産者の表で1人にしか付けられないため、外しておく。
  if (producer) {
    const sql = openTestDatabase();
    try {
      await sql`
        update public.producers set stripe_account_id = null where id = ${producer.producerId}
      `;
    } finally {
      await sql.end();
    }
    producer = undefined;
  }
});

function signedRequest(payload: string): Request {
  const signer = new Stripe("sk_test_dummy");
  return new Request("http://localhost/api/webhooks/stripe", {
    method: "POST",
    headers: {
      "stripe-signature": signer.webhooks.generateTestHeaderString({
        payload,
        secret: webhookSecret,
      }),
    },
    body: payload,
  });
}

describe("Stripe の知らせの入口", () => {
  it("生産者のアカウントの状態の知らせを受けると、そのアカウントを読み直し、支払いの受け付けと入金を書く(IF-053、TRN-035)", async () => {
    expect(
      accountId.startsWith("acct_"),
      "STRIPE_TEST_CONNECTED_ACCOUNT_ID がありません",
    ).toBe(true);
    producer = await createProducer(db, { stripeAccountId: accountId });
    const payload = JSON.stringify({
      id: "evt_integration",
      object: "v2.core.event",
      type: "v2.core.account[configuration.merchant].capability_status_updated",
      created: new Date().toISOString(),
      livemode: false,
      related_object: {
        id: accountId,
        type: "v2.core.account",
        url: `/v2/core/accounts/${accountId}`,
      },
    });

    const response = await POST(signedRequest(payload));

    expect(response.status).toBe(200);
    const { data, error } = await db
      .from("producers")
      .select(
        "stripe_payments_enabled, stripe_payouts_enabled, stripe_state_version",
      )
      .eq("id", producer.producerId)
      .single();
    if (error) {
      throw error;
    }
    // テスト用の連結アカウントは、カード決済と入金が有効である(tests/integration/test-connected-account.test.ts)。
    expect(data).toEqual({
      stripe_payments_enabled: true,
      stripe_payouts_enabled: true,
      stripe_state_version: 1,
    });
  });
});
