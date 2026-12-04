import "server-only";

import { randomUUID } from "node:crypto";

import { createAdminClient } from "@/lib/supabase/admin";
import { createUserClient } from "@/lib/supabase/user";
import {
  createInvitedAccount,
  deleteInvitedAccount,
  expiringLinkTokenHash,
  expiringLinkUrl,
  getSignedInAccount,
  issueExpiringLink,
} from "@/modules/account";

import * as consent from "./consent";
import * as invitations from "./invitations";
import * as recipients from "./notification-recipients";

// 生産者(基本設計書の SYS-034)。生産者の招待(ENT-006)と、生産者(ENT-005)のデータを持つ。

export type {
  CancelInvitationResult,
  OpenInvitation,
  ResendInvitationResult,
  SendInvitationResult,
} from "./invitations";
export type {
  ConsentInput,
  ConsentResult,
  InvitationLinkCheck,
  ReissueResult,
  UnusableInvitationStatus,
} from "./consent";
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

function createConsentDeps(): consent.ConsentDeps {
  return {
    db: createAdminClient(),
    expiringLinkTokenHash,
    createInvitedAccount,
    deleteInvitedAccount,
    issueExpiringLink,
    newId: randomUUID,
  };
}

// 会員が、役割が外れていない生産者かを返す。退会の画面(SCR-031)で、退会できないことを先に示すために使う(TRN-041)。
// 退会できるかを最後に決めるのは、退会の書き込みのデータベースの関数である。
export async function isActiveProducerMember(
  memberId: string,
): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from("producers")
    .select("id")
    .eq("member_id", memberId)
    .is("removed_at", null)
    .maybeSingle();
  if (error) {
    throw error;
  }
  return data !== null;
}

// 招待を受ける画面(SCR-032)を開いたときに、リンクの状態を返す。何も変えない(AUTH-017)。
export function checkProducerInvitationLink(
  token: string,
): Promise<consent.InvitationLinkCheck> {
  return consent.checkInvitationLink(createConsentDeps(), token);
}

// 招待に同意する(SCR-032。TRN-034、FR-002、FR-003)。入口は、パスワードの長さを確かめてから呼ぶ(checkPassword)。
export function acceptProducerInvitation(
  token: string,
  input: consent.ConsentInput,
): Promise<consent.ConsentResult> {
  return consent.acceptInvitation(createConsentDeps(), token, input);
}

// 期限の過ぎたリンクのページから、新しいリンクを送らせる(SCR-032。FR-229)。
// 入口は、人のブラウザからの送信かを確かめてから呼ぶ(AUTH-044)。
export function reissueProducerInvitationLink(
  token: string,
): Promise<consent.ReissueResult> {
  return consent.reissueInvitationLink(createConsentDeps(), token);
}
