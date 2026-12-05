import type Stripe from "stripe";

// Stripe の知らせ(Webhook)の署名を確かめ、種類と、どの生産者のアカウントのものかを返す(基本設計書の IF-042、SYS-042)。
// 知らせは、種類と、指すものの ID だけが入る形(thin)で受ける。中身では状態を決めず、合図にだけ使う(IF-043)。
// 署名の計算は自分で書かず、Stripe のライブラリに任せる。署名が合わない、時刻が古い、ヘッダーがないときは、例外を投げる。
// 本文は、加工していない文字列を渡す。JSON として読んでから文字列に戻すと、署名が合わなくなる。

export type StripeEventNotice = {
  id: string;
  type: string;
  // 生産者の Stripe のアカウントの ID。生産者のアカウントの状態の知らせ(IF-053)は、プラットフォームのアカウントの範囲に届き、
  // 指すもの(related_object)が生産者のアカウントである。生産者のアカウントで起きた出来事の知らせ(IF-049〜IF-052)は、
  // 連結アカウントの範囲に届き、context が生産者のアカウントである(ADR-0012 の「確認できた事実(2026-12-05 の追加、Issue #223)」)。
  // どちらでもないときは null である。
  accountId: string | null;
};

const ACCOUNT_EVENT_PREFIX = "v2.core.account";

export function parseEventNotification(
  stripe: Stripe,
  payload: string,
  signature: string,
  webhookSecret: string,
): StripeEventNotice {
  const notification = stripe.parseEventNotification(
    payload,
    signature,
    webhookSecret,
  );
  // 指すものが ID を持たない種類(残高の設定など)もあるため、ID を持たないときは undefined として読む。
  const relatedObject = (
    "related_object" in notification ? notification.related_object : null
  ) as { id?: string } | null;
  const relatedId = relatedObject?.id;
  const accountId: string | undefined = notification.type.startsWith(
    ACCOUNT_EVENT_PREFIX,
  )
    ? relatedId
    : notification.context?.toString();
  return {
    id: notification.id,
    type: notification.type,
    // 生産者のアカウントの ID の形(acct_ で始まる)のときだけ返す。
    accountId: accountId?.startsWith("acct_") ? accountId : null,
  };
}
