import { beforeEach, describe, expect, it } from "vitest";

import { createFirstOwner } from "../../../scripts/create-first-owner.mjs";
import {
  createMember,
  uniqueEmail,
} from "../../../tests/support/account-fixtures";
import {
  createTestSupabase,
  resetDatabase,
} from "../../../tests/support/supabase";

// 最初のオーナーを作るスクリプト(scripts/create-first-owner.mjs。FR-167)を、ローカルの Supabase に接続して確かめる(TST-004)。
// オーナーは1人だけで、オーナーがいるかどうかはすべての記録で決まるため、ほかのテストと同時に動かさず(TST-023)、
// テストごとに記録を消してから始める。

const db = createTestSupabase();
const password = "correct-horse-battery";

async function findKind(email: string): Promise<string | null> {
  const { data, error } = await db.rpc("account_find_registration_target", {
    p_email: email,
  });
  if (error) {
    throw error;
  }
  return data.kind;
}

async function findOwners() {
  const { data, error } = await db
    .from("admins")
    .select("id, role")
    .eq("role", "owner");
  if (error) {
    throw error;
  }
  return data;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("createFirstOwner", () => {
  it("オーナーがいないときは、最初のオーナーを作る(FR-167)", async () => {
    const email = uniqueEmail();

    const result = await createFirstOwner({ db, email, password });

    expect(result.status).toBe("created");
    const owners = await findOwners();
    expect(owners).toEqual([{ id: result.adminId, role: "owner" }]);
    expect(await findKind(email)).toBe("admin");
  });

  it("メールアドレスは、前後の空白を除き、小文字にそろえる", async () => {
    const email = uniqueEmail();

    const result = await createFirstOwner({
      db,
      email: `  ${email.toUpperCase()} `,
      password,
    });

    expect(result.status).toBe("created");
    expect(await findKind(email)).toBe("admin");
  });

  it("オーナーがいるときは、作らず、作りかけたアカウントも残さない(FR-167)", async () => {
    await createFirstOwner({ db, email: uniqueEmail(), password });
    const second = uniqueEmail();

    expect(await createFirstOwner({ db, email: second, password })).toEqual({
      status: "owner_exists",
    });

    expect(await findOwners()).toHaveLength(1);
    expect(await findKind(second)).toBe("new");
  });

  it("会員のメールアドレスでは、作らない(AUTH-011)", async () => {
    const member = await createMember(db);

    expect(
      await createFirstOwner({ db, email: member.email, password }),
    ).toEqual({ status: "email_in_use" });

    expect(await findOwners()).toEqual([]);
    expect(await findKind(member.email)).toBe("member");
  });

  it("パスワードとメールアドレスの決まりに合わないときは、作らない", async () => {
    expect(
      await createFirstOwner({ db, email: uniqueEmail(), password: "short" }),
    ).toEqual({ status: "password_too_short" });
    expect(
      await createFirstOwner({
        db,
        email: uniqueEmail(),
        password: "a".repeat(73),
      }),
    ).toEqual({ status: "password_too_long" });
    expect(
      await createFirstOwner({ db, email: "not-an-email", password }),
    ).toEqual({ status: "email_invalid" });
    expect(await findOwners()).toEqual([]);
  });
});
