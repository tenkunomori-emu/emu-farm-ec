import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

// 送った知らせ(ENT-023)の読み書き。書くのは「知らせ」だけである(基本設計書の SYS-043)。

const notificationKinds = [
  "registration_confirmation",
  "already_registered",
  "password_reset",
  "member_registration_refused",
  "second_factor_enrollment",
  "second_factor_registered",
  "second_factor_removed",
  "producer_invitation",
  "producer_stripe_requirements",
  "second_factor_all_removed",
] as const;

export type NotificationKind = (typeof notificationKinds)[number];

type SentNotificationRow =
  Database["public"]["Tables"]["sent_notifications"]["Row"];

export type NotificationRecord = Pick<
  SentNotificationRow,
  | "id"
  | "recipient_member_id"
  | "recipient_link_id"
  | "recipient_admin_id"
  | "recipient_producer_id"
  | "sent_at"
  | "skipped_at"
  | "undelivered_at"
> & { kind: NotificationKind };

export type NotificationStore = {
  find(id: string): Promise<NotificationRecord | null>;
  // 送り直す知らせを、古い順に選ぶ(notification_list_unsent)。
  listUnsent(limit: number): Promise<NotificationRecord[]>;
  // まだ送った日時がないときだけ入れる。同じ回が2度動いても、日時を上書きしない(OPS-032)。
  markSent(id: string, sentAt: Date): Promise<void>;
  // 送らないと決めた日時を入れる。入れた知らせは、送り直す知らせに選ばれなくなる。
  markSkipped(id: string, skippedAt: Date): Promise<void>;
  // 届かなかったことが分かった日時を入れる(IF-107)。空のときだけ入れ、何度呼んでも、最初の日時を残す。
  // 送らないと決めた知らせには入れない(表の決まり sent_notifications_undelivered_check)。
  markUndelivered(id: string, undeliveredAt: Date): Promise<void>;
};

const columns =
  "id, kind, recipient_member_id, recipient_link_id, recipient_admin_id, recipient_producer_id, sent_at, skipped_at, undelivered_at";

// kind の列は text で、値は表の決まり(sent_notifications_kind_check)で限っている。
// 作った型には決まりが入らないため、読んだときに確かめる。
function toRecord(
  row: Pick<SentNotificationRow, "kind" | keyof NotificationRecord>,
): NotificationRecord {
  const kind = notificationKinds.find((k) => k === row.kind);
  if (!kind) {
    throw new Error(`送った知らせの種類が分かりません: ${row.kind}`);
  }
  return {
    id: row.id,
    kind,
    recipient_member_id: row.recipient_member_id,
    recipient_link_id: row.recipient_link_id,
    recipient_admin_id: row.recipient_admin_id,
    recipient_producer_id: row.recipient_producer_id,
    sent_at: row.sent_at,
    skipped_at: row.skipped_at,
    undelivered_at: row.undelivered_at,
  };
}

export function createNotificationStore(
  db: SupabaseClient<Database>,
): NotificationStore {
  return {
    async find(id) {
      const { data, error } = await db
        .from("sent_notifications")
        .select(columns)
        .eq("id", id)
        .maybeSingle();
      if (error) {
        throw error;
      }
      return data ? toRecord(data) : null;
    },
    async listUnsent(limit) {
      const { data, error } = await db.rpc("notification_list_unsent", {
        p_limit: limit,
      });
      if (error) {
        throw error;
      }
      return data.map(toRecord);
    },
    async markSent(id, sentAt) {
      const { error } = await db
        .from("sent_notifications")
        .update({ sent_at: sentAt.toISOString() })
        .eq("id", id)
        .is("sent_at", null)
        .is("skipped_at", null);
      if (error) {
        throw error;
      }
    },
    async markSkipped(id, skippedAt) {
      const { error } = await db
        .from("sent_notifications")
        .update({ skipped_at: skippedAt.toISOString() })
        .eq("id", id)
        .is("sent_at", null)
        .is("skipped_at", null);
      if (error) {
        throw error;
      }
    },
    async markUndelivered(id, undeliveredAt) {
      const { error } = await db
        .from("sent_notifications")
        .update({ undelivered_at: undeliveredAt.toISOString() })
        .eq("id", id)
        .is("skipped_at", null)
        .is("undelivered_at", null);
      if (error) {
        throw error;
      }
    },
  };
}
