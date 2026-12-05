import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";
import {
  getMemberRecipient,
  getPasswordResetRecipient,
  getRegistrationConfirmationRecipient,
  getSecondFactorEnrollmentRecipient,
} from "@/modules/account/notification-recipients";
import { getAdminRecipient } from "@/modules/admin/recipients";
import { expiringLinkUrl } from "@/modules/account/expiring-link";
import {
  getProducerInvitationRecipient,
  getProducerStripeNoticeRecipient,
} from "@/modules/producer/notification-recipients";
import type { MailSender } from "@/modules/notification/mail-sender";
import type { NotificationDeps } from "@/modules/notification/send";
import { createNotificationStore } from "@/modules/notification/store";
import type { Mail } from "@/modules/notification/templates";

import { testLinkTokenSecret } from "./account-fixtures";

// 「知らせ」のテストの道具。データベースは、ローカルの Supabase を使い、メール送信サービスだけを置き換える(基本設計書の TST-013、TST-015)。

export const testSiteUrl = "https://example.com";

// メール送信サービスの置き換え。受け取った中身を覚える(TST-021)。
// 同じ鍵のリクエストは、Resend と同じく、二度目からは送らない(IF-105)。
// fail が理由を返したリクエストは、送れなかったことにする。
export function fakeMailSender(
  fail: (idempotencyKey: string) => string | null = () => null,
) {
  const delivered: { mail: Mail; key: string }[] = [];
  const mailSender: MailSender = {
    async send(mail, key) {
      const reason = fail(key);
      if (reason) {
        return { ok: false, reason };
      }
      if (!delivered.some((entry) => entry.key === key)) {
        delivered.push({ mail, key });
      }
      return { ok: true };
    },
  };
  return { mailSender, delivered };
}

// 本物の依存(index.ts が組み立てるもの)と同じ形で、メール送信サービスと時刻だけを差し替える。
// 送ってよい宛先(OPS-011)は、allowedRecipients で渡す。
export function createTestNotificationDeps(
  db: SupabaseClient<Database>,
  options: {
    mailSender: MailSender;
    allowedRecipients: readonly string[];
    now?: () => Date;
  },
): NotificationDeps {
  const now = options.now ?? (() => new Date());
  const readDeps = {
    db,
    linkTokenSecret: testLinkTokenSecret,
    siteUrl: testSiteUrl,
    now,
  };
  const producerReadDeps = {
    db,
    expiringLinkUrl: (path: string, id: string) =>
      expiringLinkUrl(
        { linkTokenSecret: testLinkTokenSecret, siteUrl: testSiteUrl },
        path,
        id,
      ),
    getMemberRecipient: (memberId: string) =>
      getMemberRecipient(readDeps, memberId),
    now,
  };
  return {
    store: createNotificationStore(db),
    mailSender: options.mailSender,
    recipients: {
      getRegistrationConfirmationRecipient: (linkId) =>
        getRegistrationConfirmationRecipient(readDeps, linkId),
      getMemberRecipient: (memberId) => getMemberRecipient(readDeps, memberId),
      getPasswordResetRecipient: (linkId) =>
        getPasswordResetRecipient(readDeps, linkId),
      getAdminRecipient: (adminId) => getAdminRecipient({ db }, adminId),
      getSecondFactorEnrollmentRecipient: (linkId) =>
        getSecondFactorEnrollmentRecipient(readDeps, linkId),
      getProducerInvitationRecipient: (linkId) =>
        getProducerInvitationRecipient(producerReadDeps, linkId),
      getProducerStripeNoticeRecipient: (notificationId) =>
        getProducerStripeNoticeRecipient(producerReadDeps, notificationId),
    },
    recipientPolicy: {
      appEnv: "development",
      allowedRecipients: options.allowedRecipients,
    },
    siteUrl: testSiteUrl,
    now,
  };
}

export async function findNotification(
  db: SupabaseClient<Database>,
  id: string,
) {
  const { data, error } = await db
    .from("sent_notifications")
    .select("sent_at, skipped_at, undelivered_at")
    .eq("id", id)
    .single();
  if (error) {
    throw error;
  }
  return data;
}
