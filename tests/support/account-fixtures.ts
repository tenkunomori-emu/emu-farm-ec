import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";
import { createLinkToken, hashLinkToken } from "@/modules/account/link-token";

import { openTestDatabase } from "./supabase";

// 会員とログインのテストの記録を作る道具。記録は、テストごとに、コードで作る(基本設計書の TST-023)。
// 期限は、記録した日時を過去にして確かめるため(TST-025)、日時を指定できるようにしてある。

type Db = SupabaseClient<Database>;

const hour = 60 * 60 * 1000;

// テストの記録に使う、リンクの値を作る秘密の値。
export const testLinkTokenSecret = "test-link-token-secret-0123456789abcdef";

export function uniqueEmail(): string {
  return `test-${randomUUID()}@example.com`;
}

// Supabase Auth のアカウントを作る。
export async function createAuthUser(
  db: Db,
  email: string = uniqueEmail(),
  password: string = `pw-${randomUUID()}`,
): Promise<{ authUserId: string; email: string }> {
  const { data, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) {
    throw error;
  }
  return { authUserId: data.user.id, email };
}

export type Application = {
  authUserId: string;
  email: string;
  linkId: string;
  notificationId: string;
};

// 確認を待っている申し込み(アカウント、登録の確認のリンク、登録の確認の知らせ)を作る。
export async function createApplication(
  db: Db,
  options: { createdAt?: Date; expiresAt?: Date } = {},
): Promise<Application> {
  const createdAt = options.createdAt ?? new Date();
  const expiresAt = options.expiresAt ?? new Date(createdAt.getTime() + hour);
  const { authUserId, email } = await createAuthUser(db);
  const linkId = randomUUID();
  const notificationId = randomUUID();

  const tokenHash = hashLinkToken(createLinkToken(testLinkTokenSecret, linkId));
  const link = await db.from("expiring_links").insert({
    id: linkId,
    purpose: "registration_confirmation",
    auth_user_id: authUserId,
    token_hash: `\\x${tokenHash.toString("hex")}`,
    expires_at: expiresAt.toISOString(),
    created_at: createdAt.toISOString(),
  });
  if (link.error) {
    throw link.error;
  }
  const notification = await db.from("sent_notifications").insert({
    id: notificationId,
    kind: "registration_confirmation",
    recipient_link_id: linkId,
    created_at: createdAt.toISOString(),
  });
  if (notification.error) {
    throw notification.error;
  }
  return { authUserId, email, linkId, notificationId };
}

export type Member = { authUserId: string; email: string; memberId: string };

// 会員を作る。ログインを確かめるテストは、パスワードを渡す。
export async function createMember(
  db: Db,
  options: { email?: string; password?: string } = {},
): Promise<Member> {
  const { authUserId, email } = await createAuthUser(
    db,
    options.email,
    options.password,
  );
  const { data, error } = await db
    .from("members")
    .insert({
      auth_user_id: authUserId,
      terms_agreed_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error) {
    throw error;
  }
  return { authUserId, email, memberId: data.id };
}

export type Admin = { authUserId: string; email: string; adminId: string };

// スタッフの管理者を作る。ログインを確かめるテストは、パスワードを渡す。
// オーナーは、1人だけのため(admins_one_owner_idx)、ほかのテストと同時に動くテストでは作らない。
// オーナーを作るテストは、すべての記録を扱うテスト(*.serial.test.ts)にする(TST-023)。
export async function createStaff(
  db: Db,
  options: { email?: string; password?: string; removed?: boolean } = {},
): Promise<Admin> {
  const { authUserId, email } = await createAuthUser(
    db,
    options.email,
    options.password,
  );
  const { data, error } = await db
    .from("admins")
    .insert({
      auth_user_id: authUserId,
      role: "staff",
      removed_at: options.removed ? new Date().toISOString() : null,
    })
    .select("id")
    .single();
  if (error) {
    throw error;
  }
  return { authUserId, email, adminId: data.id };
}

// オーナーの管理者を作る。オーナーは1人だけのため(admins_one_owner_idx)、今のオーナーがいれば、スタッフに変えてから作る
// (オーナーの引き継ぎ(FR-175)と同じく、前のオーナーはスタッフとして残る)。
// ほかのテストのオーナーを変えるため、すべての記録を扱うテスト(*.serial.test.ts、*.serial.spec.ts)だけが呼ぶ(TST-023)。
export async function replaceOwner(
  db: Db,
  options: { email?: string; password?: string } = {},
): Promise<Admin> {
  // 管理者の表は、シークレットキーから書き換えられない。テストのために権限を足さず、データベースに直接接続して変える。
  const sql = openTestDatabase();
  try {
    await sql`update public.admins set role = 'staff' where role = 'owner'`;
  } finally {
    await sql.end();
  }
  const { authUserId, email } = await createAuthUser(
    db,
    options.email,
    options.password,
  );
  const { data, error } = await db
    .from("admins")
    .insert({ auth_user_id: authUserId, role: "owner" })
    .select("id")
    .single();
  if (error) {
    throw error;
  }
  return { authUserId, email, adminId: data.id };
}

// すでに登録されている知らせを、送る前のものとして作る。
export async function createAlreadyRegisteredNotification(
  db: Db,
  memberId: string,
  createdAt: Date = new Date(),
): Promise<string> {
  const notificationId = randomUUID();
  const { error } = await db.from("sent_notifications").insert({
    id: notificationId,
    kind: "already_registered",
    recipient_member_id: memberId,
    created_at: createdAt.toISOString(),
  });
  if (error) {
    throw error;
  }
  return notificationId;
}
