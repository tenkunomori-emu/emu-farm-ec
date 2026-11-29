import "server-only";

import { randomUUID } from "node:crypto";

import { requireEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

import * as cleanup from "./cleanup";
import { assertLinkTokenSecret } from "./link-token";
import * as recipients from "./notification-recipients";
import * as registration from "./registration";

export type {
  MemberRecipient,
  RegistrationConfirmationRecipient,
} from "./notification-recipients";
export type {
  RegistrationApplication,
  RegistrationApplicationError,
  RegistrationApplicationInput,
  RegistrationApplicationValidation,
  RegistrationConfirmation,
} from "./registration";
export {
  PASSWORD_MIN_LENGTH,
  validateRegistrationApplication,
} from "./registration";

function requireLinkTokenSecret(): string {
  const linkTokenSecret = requireEnv("LINK_TOKEN_SECRET");
  assertLinkTokenSecret(linkTokenSecret);
  return linkTokenSecret;
}

function createReadDeps(): recipients.AccountReadDeps {
  const linkTokenSecret = requireLinkTokenSecret();
  return {
    db: createAdminClient(),
    linkTokenSecret,
    siteUrl: requireEnv("SITE_URL"),
    now: () => new Date(),
  };
}

export function getRegistrationConfirmationRecipient(linkId: string) {
  return recipients.getRegistrationConfirmationRecipient(
    createReadDeps(),
    linkId,
  );
}

export function getMemberRecipient(memberId: string) {
  return recipients.getMemberRecipient(createReadDeps(), memberId);
}

// 会員の登録の申し込みを処理し、送る知らせの id を返す。送る知らせがないときは、null を返す。
// 入口は、入力を確かめ(validateRegistrationApplication)、応答を返したあとに呼ぶ(FR-142)。
export function applyForRegistration(
  application: registration.RegistrationApplication,
): Promise<string | null> {
  return registration.applyForRegistration(
    {
      db: createAdminClient(),
      linkTokenSecret: requireLinkTokenSecret(),
      now: () => new Date(),
      newId: randomUUID,
    },
    application,
  );
}

// 登録の確認のリンクで、会員にする。登録の確認のページで「登録を完了する」が押されたときに呼ぶ(AUTH-017)。
export function confirmRegistration(
  token: string,
): Promise<registration.RegistrationConfirmation> {
  return registration.confirmRegistration({ db: createAdminClient() }, token);
}

// 1時間ごとの定期実行の処理の入口が呼ぶ(OPS-039)。
export function deleteExpiredApplications(): Promise<cleanup.CleanupResult> {
  return cleanup.deleteExpiredApplications(createCleanupDeps());
}

export function deleteFinishedRegistrationLinks(): Promise<number> {
  return cleanup.deleteFinishedRegistrationLinks(createCleanupDeps());
}

function createCleanupDeps(): cleanup.CleanupDeps {
  return { db: createAdminClient(), now: () => new Date() };
}
