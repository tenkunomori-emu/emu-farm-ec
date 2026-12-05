import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

import { PRODUCER_INVITATION_PATH } from "./invitations";

// 「知らせ」が、送るときに宛先と中身を読むための読み取り(基本設計書の IF-057、SYS-043)。
// 生産者の招待(ENT-006)のデータを持つのは「生産者」である(SYS-034)。

export type ProducerReadDeps = {
  db: SupabaseClient<Database>;
  // リンクの URL は「会員とログイン」が作る(SYS-049)。
  expiringLinkUrl: (path: string, linkId: string) => string;
  // 会員のメールアドレスは「会員とログイン」が読む(SYS-043)。
  getMemberRecipient: (memberId: string) => Promise<{ to: string } | null>;
  now: () => Date;
};

export type ProducerInvitationRecipient = { to: string; inviteUrl: string };

// 生産者の招待のメール(IF-090)の宛先と、招待を受ける画面(SCR-032)のリンク。
// リンクが使えないとき(期限を過ぎた、使った、送り直しや取り消しで使えなくした)と、招待が受けられたか取り消されたときは、
// null を返す。null のときは、メールを送らない(IF-106)。期限は、確かめるときに、期限そのもので決める(AUTH-016)。
export async function getProducerInvitationRecipient(
  deps: ProducerReadDeps,
  linkId: string,
): Promise<ProducerInvitationRecipient | null> {
  const { data: link, error } = await deps.db
    .from("expiring_links")
    .select("id, producer_invitation_id")
    .eq("id", linkId)
    .eq("purpose", "producer_invitation")
    .is("used_at", null)
    .is("revoked_at", null)
    .gt("expires_at", deps.now().toISOString())
    .maybeSingle();
  if (error) {
    throw error;
  }
  // 招待のリンクは、必ず招待を指す(表の決まり expiring_links_target_check)。
  if (!link?.producer_invitation_id) {
    return null;
  }

  const { data: invitation, error: invitationError } = await deps.db
    .from("producer_invitations")
    .select("email")
    .eq("id", link.producer_invitation_id)
    .is("accepted_at", null)
    .is("cancelled_at", null)
    .maybeSingle();
  if (invitationError) {
    throw invitationError;
  }
  // まだ受けられていない招待は、必ずメールアドレスを持つ(表の決まり producer_invitations_email_kept_check)。
  if (!invitation?.email) {
    return null;
  }
  return {
    to: invitation.email,
    inviteUrl: deps.expiringLinkUrl(PRODUCER_INVITATION_PATH, link.id),
  };
}

// Stripe の求めと、受け付けが止まった知らせ(IF-083)の宛先と、伝える中身。中身は、知らせを記録したときの状態である
// (producer_stripe_notices。送り直しでも同じ文面にするため。IF-105)。
// 宛先は、生産者の会員のメールアドレスである。会員を読めないとき(退会した会員)は null を返し、メールを送らない。
// 生産者の役割が外れた生産者には、登録したメールアドレス(ENT-005)に送る(ADR-0012 の「影響とリスク」)。
// 役割が外れるとき(TRN-041)に、そのメールアドレスを生産者に写す作りは、生産者の退会で作る。
export type ProducerStripeNoticeRecipient = {
  to: string;
  paymentsEnabled: boolean;
  requirementsDue: boolean;
  deadline: string | null;
  payoutsEnabled: boolean;
};

export async function getProducerStripeNoticeRecipient(
  deps: ProducerReadDeps,
  notificationId: string,
): Promise<ProducerStripeNoticeRecipient | null> {
  const { data: notice, error } = await deps.db
    .from("producer_stripe_notices")
    .select(
      "payments_enabled, requirements_due, requirements_deadline, payouts_enabled, producers (member_id)",
    )
    .eq("notification_id", notificationId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!notice?.producers) {
    return null;
  }
  const recipient = await deps.getMemberRecipient(notice.producers.member_id);
  if (!recipient) {
    return null;
  }
  return {
    to: recipient.to,
    paymentsEnabled: notice.payments_enabled,
    requirementsDue: notice.requirements_due,
    deadline: notice.requirements_deadline,
    payoutsEnabled: notice.payouts_enabled,
  };
}
