import type { SupabaseClient } from "@supabase/supabase-js";

// 送った知らせ(ENT-023)の読み書き。書くのは「知らせ」だけである(基本設計書の SYS-043)。

export type NotificationKind =
  "registration_confirmation" | "already_registered";

export type NotificationRecord = {
  id: string;
  kind: NotificationKind;
  recipient_member_id: string | null;
  recipient_link_id: string | null;
  sent_at: string | null;
};

export type NotificationStore = {
  find(id: string): Promise<NotificationRecord | null>;
  // 送り直す知らせを、古い順に選ぶ(notification_list_unsent)。
  listUnsent(limit: number): Promise<NotificationRecord[]>;
  // まだ送った日時がないときだけ入れる。同じ回が2度動いても、日時を上書きしない(OPS-032)。
  markSent(id: string, sentAt: Date): Promise<void>;
};

const columns = "id, kind, recipient_member_id, recipient_link_id, sent_at";

export function createNotificationStore(db: SupabaseClient): NotificationStore {
  return {
    async find(id) {
      const { data, error } = await db
        .from("sent_notifications")
        .select(columns)
        .eq("id", id)
        .maybeSingle<NotificationRecord>();
      if (error) {
        throw error;
      }
      return data;
    },
    async listUnsent(limit) {
      const { data, error } = await db.rpc("notification_list_unsent", {
        p_limit: limit,
      });
      if (error) {
        throw error;
      }
      // 関数は、送った知らせ(sent_notifications)の行を返す。
      return data as NotificationRecord[];
    },
    async markSent(id, sentAt) {
      const { error } = await db
        .from("sent_notifications")
        .update({ sent_at: sentAt.toISOString() })
        .eq("id", id)
        .is("sent_at", null);
      if (error) {
        throw error;
      }
    },
  };
}
