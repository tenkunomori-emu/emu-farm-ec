import "server-only";

import { randomUUID } from "node:crypto";

import { createAdminClient } from "@/lib/supabase/admin";
import { createUserClient } from "@/lib/supabase/user";
import {
  expiringLinkUrl,
  getSignedInAccount,
  issueExpiringLink,
} from "@/modules/account";

import * as invitations from "./invitations";
import * as recipients from "./notification-recipients";

// 生産者(基本設計書の SYS-034)。生産者の招待(ENT-006)のデータを持つ。

export type {
  CancelInvitationResult,
  OpenInvitation,
  ResendInvitationResult,
  SendInvitationResult,
} from "./invitations";
export type { ProducerInvitationRecipient } from "./notification-recipients";
export { PRODUCER_INVITATION_PATH } from "./invitations";

function createInvitationDeps(): invitations.InvitationDeps {
  return {
    db: createAdminClient(),
    createUserClient,
    getSignedInAccount,
    issueExpiringLink,
    newId: randomUUID,
  };
}

// 生産者の招待を、メールアドレスを指定して送る(SCR-047 の入力欄。FR-001、FR-004、FR-219)。
// 入口は、メールアドレスの形を確かめてから呼ぶ。
export function sendProducerInvitation(
  accessToken: string,
  email: string,
): Promise<invitations.SendInvitationResult> {
  return invitations.sendInvitation(createInvitationDeps(), accessToken, email);
}

// 一覧の行から、生産者の招待を送り直す(SCR-047。FR-219)。招待の id で送り直す。
export function resendProducerInvitation(
  accessToken: string,
  invitationId: string,
): Promise<invitations.ResendInvitationResult> {
  return invitations.resendInvitation(
    createInvitationDeps(),
    accessToken,
    invitationId,
  );
}

// まだ受けられていない生産者の招待を取り消す(SCR-047。FR-231)。
export function cancelProducerInvitation(
  accessToken: string,
  invitationId: string,
): Promise<invitations.CancelInvitationResult> {
  return invitations.cancelInvitation(
    createInvitationDeps(),
    accessToken,
    invitationId,
  );
}

// まだ受けられていない生産者の招待の一覧(SCR-047。FR-230)。
export function listOpenProducerInvitations(
  accessToken: string,
): Promise<invitations.OpenInvitation[]> {
  return invitations.listOpenInvitations({ createUserClient }, accessToken);
}

// 生産者の招待のメールの宛先(IF-057、IF-090)。「知らせ」が、送るときに呼ぶ。
export function getProducerInvitationRecipient(linkId: string) {
  return recipients.getProducerInvitationRecipient(
    { db: createAdminClient(), expiringLinkUrl, now: () => new Date() },
    linkId,
  );
}
