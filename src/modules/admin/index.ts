import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import * as recipients from "./recipients";

// 管理者の機能(基本設計書の SYS-041)。管理者(ENT-025)のデータを持つ。

export type { AdminRecipient } from "./recipients";

// 管理者への知らせの宛先(IF-057)。「知らせ」が、送るときに呼ぶ。
export function getAdminRecipient(adminId: string) {
  return recipients.getAdminRecipient({ db: createAdminClient() }, adminId);
}
