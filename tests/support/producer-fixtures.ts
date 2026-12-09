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
    // ログインを確かめるテスト(E2E テスト)は、パスワードを渡す。
    password?: string;
  } = {},
): Promise<Producer> {
  const staff = await createStaff(db);
  const member = await createMember(db, { password: options.password });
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

// 生産者の Stripe のアカウントを読み直した日時を変える。1日1回の突き合わせで選ぶ順を、待たずに確かめるためである(TST-025)。
export async function setStripeCheckedAt(
  producerId: string,
  checkedAt: Date | null,
): Promise<void> {
  const sql = openTestDatabase();
  try {
    await sql`
      update public.producers
      set stripe_checked_at = ${checkedAt}
      where id = ${producerId}
    `;
  } finally {
    await sql.end();
  }
}

// 生産者の Stripe のアカウントの状態の版の番号を上げる。ほかの処理が先に書いたこと(同じ時に届いた知らせ)を起こすためである。
export async function bumpStripeStateVersion(
  producerId: string,
): Promise<void> {
  const sql = openTestDatabase();
  try {
    await sql`
      update public.producers
      set stripe_state_version = stripe_state_version + 1
      where id = ${producerId}
    `;
  } finally {
    await sql.end();
  }
}

// 生産者の、最後に Stripe から読み直した状態を変える。Stripe が情報を求めている生産者の画面を、Stripe を呼ばずに確かめるためである。
// 期限は、求めがあるときだけ入れられる(producers_stripe_requirements_deadline_check)。
export async function setStripeAccountState(
  producerId: string,
  state: {
    requirementsDue: boolean;
    requirementsDeadline: Date | null;
    paymentsEnabled: boolean;
  },
): Promise<void> {
  const sql = openTestDatabase();
  try {
    await sql`
      update public.producers
      set stripe_requirements_due = ${state.requirementsDue},
          stripe_requirements_deadline = ${state.requirementsDeadline},
          stripe_payments_enabled = ${state.paymentsEnabled}
      where id = ${producerId}
    `;
  } finally {
    await sql.end();
  }
}

// Stripe のアカウントの ID を、ほかの生産者から外す。ID は生産者の表で1つにしか付けられないため、
// 実在するテスト用のアカウント(STRIPE_TEST_CONNECTED_ACCOUNT_ID)を使う前に、手元で前に動かしたテストの記録から外す。
export async function releaseStripeAccountId(accountId: string): Promise<void> {
  const sql = openTestDatabase();
  try {
    await sql`
      update public.producers
      set stripe_account_id = null
      where stripe_account_id = ${accountId}
    `;
  } finally {
    await sql.end();
  }
}

// 生産者の公開の情報(producer_profiles)に、表記と発送元を入れる。管理者の画面に示されることを確かめるためである。
// 公開の情報の表は、どの立場からも直接は書けない(書き込みは、ログインした生産者の関数で行う)。テストのために権限を足さず、
// データベースに直接接続して入れる。
export async function setProducerLegalNotice(
  producerId: string,
  notice: {
    sellerName: string;
    postalCode: string;
    prefectureCode: number;
    addressLine: string;
    phone: string;
    shippingPrefectureCode: number;
  },
): Promise<void> {
  const sql = openTestDatabase();
  try {
    await sql`
      update public.producer_profiles
      set seller_type = 'individual',
          seller_name = ${notice.sellerName},
          postal_code = ${notice.postalCode},
          prefecture_code = ${notice.prefectureCode},
          address_line = ${notice.addressLine},
          phone = ${notice.phone},
          shipping_prefecture_code = ${notice.shippingPrefectureCode}
      where producer_id = ${producerId}
    `;
  } finally {
    await sql.end();
  }
}

// 生産者のページの情報(表示名と紹介文)を入れる。画面を通さずに、公開のページの表示を確かめるためである。
export async function setProducerPage(
  producerId: string,
  page: { displayName: string; introduction: string },
): Promise<void> {
  const sql = openTestDatabase();
  try {
    await sql`
      update public.producer_profiles
      set display_name = ${page.displayName},
          introduction = ${page.introduction}
      where producer_id = ${producerId}
    `;
  } finally {
    await sql.end();
  }
}
