import { randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/webhooks/resend/route";
import { applyForRegistration } from "@/modules/account/registration";
import { sendNotification } from "@/modules/notification/send";

import { testLinkTokenSecret, uniqueEmail } from "../support/account-fixtures";
import {
  createTestNotificationDeps,
  fakeMailSender,
  findNotification,
} from "../support/notification";
import {
  resendEventPayload,
  signResendWebhook,
  testResendWebhookSecret,
} from "../support/resend-webhook";
import { createTestSupabase } from "../support/supabase";

// 送ったメールが届かなかったことの知らせを、署名を付けて入口に渡し、送った知らせの記録まで確かめる
// (基本設計書の IF-107、TST-039。入口の処理(SYS-050)を含めて、テストの中から直接呼ぶ)。
// 入口とモジュールの間で、知らせの形(data.tags)がずれていないことを、ここで確かめる。
// データベースは、ローカルの Supabase を使い、メール送信サービスだけを置き換える(TST-013、TST-015)。

// 入口が読み込む「知らせ」の窓口(src/modules/notification/index.ts)は、サーバーだけで読み込む印(server-only)を持つ。
// テストはサーバーとして動かすため、印だけを置き換える。
vi.mock("server-only", () => ({}));

const db = createTestSupabase();

beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("RESEND_WEBHOOK_SECRET", testResendWebhookSecret);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

// 申し込み、登録の確認のメールを送った知らせの id を返す。
async function sentNotificationId(): Promise<string> {
  const email = uniqueEmail();
  const notificationId = await applyForRegistration(
    {
      db,
      linkTokenSecret: testLinkTokenSecret,
      now: () => new Date(),
      newId: randomUUID,
    },
    { email, password: "correct-horse-battery" },
  );
  const { mailSender } = fakeMailSender();
  expect(
    await sendNotification(
      createTestNotificationDeps(db, {
        mailSender,
        allowedRecipients: [email],
      }),
      notificationId ?? "",
    ),
  ).toBe("sent");
  return notificationId ?? "";
}

function webhookRequest(payload: string, headers: Headers): Request {
  return new Request("http://localhost/api/webhooks/resend", {
    method: "POST",
    body: payload,
    headers,
  });
}

describe("届かなかったメールの記録", () => {
  it("署名を付けた email.bounced を入口に渡すと、送った知らせに届かなかった日時が入る", async () => {
    const notificationId = await sentNotificationId();
    const payload = resendEventPayload("email.bounced", notificationId);

    const response = await POST(
      webhookRequest(payload, signResendWebhook(payload)),
    );

    expect(response.status).toBe(200);
    expect(
      (await findNotification(db, notificationId)).undelivered_at,
    ).not.toBeNull();
  });

  it("署名の合わない知らせは、入口で止まり、記録は変わらない", async () => {
    const notificationId = await sentNotificationId();
    const payload = resendEventPayload("email.bounced", notificationId);
    const headers = signResendWebhook(payload);

    const response = await POST(
      webhookRequest(payload.replace("email.bounced", "email.failed"), headers),
    );

    expect(response.status).toBe(400);
    expect(
      (await findNotification(db, notificationId)).undelivered_at,
    ).toBeNull();
  });
});
