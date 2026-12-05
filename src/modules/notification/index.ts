import "server-only";

import { requireEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getMemberRecipient,
  getPasswordResetRecipient,
  getRegistrationConfirmationRecipient,
  getSecondFactorEnrollmentRecipient,
} from "@/modules/account";
import { getAdminRecipient } from "@/modules/admin";
import {
  getProducerInvitationRecipient,
  getProducerStripeNoticeRecipient,
} from "@/modules/producer";

import * as deliveryEvents from "./delivery-events";
import { createResendMailSender } from "./mail-sender";
import { parseAllowedRecipients } from "./recipient-policy";
import * as send from "./send";
import { createNotificationStore } from "./store";

export type { DeliveryEvent, DeliveryEventOutcome } from "./delivery-events";
export type { SendOutcome } from "./send";

function createDeps(): send.NotificationDeps {
  return {
    store: createNotificationStore(createAdminClient()),
    mailSender: createResendMailSender(
      requireEnv("RESEND_API_KEY"),
      requireEnv("MAIL_FROM"),
    ),
    recipients: {
      getRegistrationConfirmationRecipient,
      getMemberRecipient,
      getPasswordResetRecipient,
      getAdminRecipient,
      getSecondFactorEnrollmentRecipient,
      getProducerInvitationRecipient,
      getProducerStripeNoticeRecipient,
    },
    recipientPolicy: {
      appEnv: process.env.APP_ENV,
      allowedRecipients: parseAllowedRecipients(
        process.env.MAIL_ALLOWED_RECIPIENTS,
      ),
    },
    siteUrl: requireEnv("SITE_URL"),
    now: () => new Date(),
  };
}

// 出来事を記録したあと、入口が、作った知らせの id で呼ぶ。
export function sendNotification(id: string): Promise<send.SendOutcome> {
  return send.sendNotification(createDeps(), id);
}

// 5分ごとの期限で動く処理の入口が呼ぶ(OPS-035)。
export function resendUnsentNotifications(): Promise<send.SendOutcome[]> {
  return send.resendUnsentNotifications(createDeps());
}

// メールを送るサービスの知らせの入口が、署名を確かめたあとに呼ぶ(IF-107)。
export function recordDeliveryEvent(
  event: deliveryEvents.DeliveryEvent,
): Promise<deliveryEvents.DeliveryEventOutcome> {
  return deliveryEvents.recordDeliveryEvent(
    {
      store: createNotificationStore(createAdminClient()),
      now: () => new Date(),
    },
    event,
  );
}
