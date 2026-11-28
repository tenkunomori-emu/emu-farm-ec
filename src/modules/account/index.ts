import "server-only";

import { requireEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

import { assertLinkTokenSecret } from "./link-token";
import * as recipients from "./notification-recipients";

export type {
  MemberRecipient,
  RegistrationConfirmationRecipient,
} from "./notification-recipients";

function createReadDeps(): recipients.AccountReadDeps {
  const linkTokenSecret = requireEnv("LINK_TOKEN_SECRET");
  assertLinkTokenSecret(linkTokenSecret);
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
