import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

import type { SignedInAccount } from "./password-reconfirm";

// 管理者が、生産者の2段階認証の手段の登録をすべて消す(SCR-048。FR-228、FR-234、FR-245、FR-254。基本設計書の AUTH-024、SYS-048)。
// 作りの決定は、Issue #321 にある。
// Next.js のアプリが、この画面がログインを終えた管理者かを確かめてから(AUTH-030)、管理用の鍵でデータベースの関数を呼ぶ。
// データベースの関数(account_admin_remove_second_factors)も、この画面のログインの状態が、外されていない管理者かを、
// もう一度確かめる(SYS-018)。片方の確かめに誤りがあっても、管理者でない人に消させないためである(NFR-011)。
// 消す相手(役割のある生産者で、退会していない会員)は、生産者の id から、データベースの関数の中で決める。会員やアカウントの id を受け取ると、生産者でない会員の手段を消す求めを作れるためである。
// 手段の行、ログインの状態、消した記録(ENT-004)、削除の知らせ(IF-089)は、関数1つの書き込みで変える(AUTH-031)。

type Db = SupabaseClient<Database>;

export type AdminRemovalDeps = {
  db: Db;
  createUserClient: (accessToken: string) => Db;
  getSignedInAccount: (accessToken: string) => Promise<SignedInAccount | null>;
};

// 手段の登録をすべて消した結果。
// removed: 消した。notificationIds の知らせ(IF-089)を、応答のあとに送る。
// no_factors: 確認済みの手段がないため、何も消さなかった。
// not_producer: 相手が、役割のある生産者でない(記録にない、役割が外れた、会員が退会した)ため、消さなかった。
// not_signed_in: この画面は、ログインを終えた管理者のログインの状態ではない。
export type AdminRemovalResult =
  | { status: "removed"; notificationIds: string[] }
  | { status: "no_factors" | "not_producer" | "not_signed_in" };

export async function removeProducerSecondFactors(
  deps: Pick<AdminRemovalDeps, "db" | "getSignedInAccount">,
  accessToken: string,
  producerId: string,
): Promise<AdminRemovalResult> {
  const account = await deps.getSignedInAccount(accessToken);
  if (account?.accountKind !== "admin") {
    return { status: "not_signed_in" };
  }
  // 生産者の id は、フォームから受け取る。形の違う値は、データベースが誤りを返すため、先に除く。
  if (!UUID_PATTERN.test(producerId)) {
    return { status: "not_producer" };
  }

  const { data, error } = await deps.db.rpc(
    "account_admin_remove_second_factors",
    {
      p_session_id: account.sessionId,
      p_auth_user_id: account.authUserId,
      p_producer_id: producerId,
    },
  );
  if (error) {
    throw error;
  }
  switch (data.status) {
    case "removed":
      return {
        status: "removed",
        notificationIds: data.notification_ids ?? [],
      };
    case "no_factors":
    case "not_producer":
      return { status: data.status };
    case "rejected":
      return { status: "not_signed_in" };
    default:
      throw new Error(
        `手段の登録をすべて消した結果が分かりません: ${data.status}`,
      );
  }
}

// 手段を消した記録(ENT-004)の1件。removedByEmail は、操作した管理者のアカウントが消えているときは null である。
export type SecondFactorRemovalRecord = {
  removedAt: string;
  removedByEmail: string | null;
};

// 生産者の、手段を消した記録を、新しい順に返す(SCR-048、SCR-007。FR-254)。
// その人のログインの状態でデータベースを呼ぶ(AUTH-040)。ログインを終えた管理者でないときは、空の一覧になる。
export async function listProducerSecondFactorRemovals(
  deps: Pick<AdminRemovalDeps, "createUserClient">,
  accessToken: string,
  producerId: string,
): Promise<SecondFactorRemovalRecord[]> {
  if (!UUID_PATTERN.test(producerId)) {
    return [];
  }
  const { data, error } = await deps
    .createUserClient(accessToken)
    .rpc("account_list_producer_second_factor_removals", {
      p_producer_id: producerId,
    });
  if (error) {
    throw error;
  }
  return data.map((row) => ({
    removedAt: row.removed_at,
    // データベースの関数が返す表の列は、型では空でないものとして作られる。空のことがある列を、null として扱う。
    removedByEmail: (row.removed_by_email as string | null) ?? null,
  }));
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
