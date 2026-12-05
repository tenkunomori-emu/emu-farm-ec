import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

import { createMember, createStaff } from "./account-fixtures";
import { openTestDatabase } from "./supabase";

// 生産者のテストの記録を作る道具。記録は、テストごとに、コードで作る(基本設計書の TST-023)。
// 生産者の表と招待の表は、シークレットキーから書けない(書き込みは関数で行う)。テストのために権限を足さず、
// データベースに直接接続して作る。

type Db = SupabaseClient<Database>;

export type Producer = {
  producerId: string;
  memberId: string;
  authUserId: string;
  email: string;
};

// 受けられた招待と、生産者の役割が付いた会員を作る。
export async function createProducer(
  db: Db,
  options: {
    createdAt?: Date;
    removed?: boolean;
    stripeAccountId?: string;
  } = {},
): Promise<Producer> {
  const staff = await createStaff(db);
  const member = await createMember(db);
  const sql = openTestDatabase();
  try {
    const [invitation] = await sql<{ id: string }[]>`
      insert into public.producer_invitations (email, invited_by_admin_id, accepted_at)
      values (null, ${staff.adminId}, now())
      returning id
    `;
    const [producer] = await sql<{ id: string }[]>`
      insert into public.producers (member_id, invitation_id, terms_agreed_at, stripe_account_id, removed_at, created_at)
      values (
        ${member.memberId},
        ${invitation.id},
        now(),
        ${options.stripeAccountId ?? null},
        ${options.removed ? new Date() : null},
        ${options.createdAt ?? new Date()}
      )
      returning id
    `;
    return {
      producerId: producer.id,
      memberId: member.memberId,
      authUserId: member.authUserId,
      email: member.email,
    };
  } finally {
    await sql.end();
  }
}

// 生産者の Stripe のアカウントを作ろうとした日時を変える。5分の間をおいた作り直しを、待たずに確かめるためである(TST-025)。
export async function setStripeAccountAttemptedAt(
  producerId: string,
  attemptedAt: Date | null,
): Promise<void> {
  const sql = openTestDatabase();
  try {
    await sql`
      update public.producers
      set stripe_account_attempted_at = ${attemptedAt}
      where id = ${producerId}
    `;
  } finally {
    await sql.end();
  }
}
