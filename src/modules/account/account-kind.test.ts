import { describe, expect, it } from "vitest";

import {
  createMember,
  createStaff,
} from "../../../tests/support/account-fixtures";
import { createTestSupabase } from "../../../tests/support/supabase";

import { activeAccountKind } from "./account-kind";

// 退会していない会員か、外されていない管理者かを、ローカルの Supabase に接続して確かめる(TST-004)。
// どのテストも、そのテストが作った記録だけを使う(TST-023)。

const db = createTestSupabase();

describe("activeAccountKind", () => {
  it("会員は member を返す", async () => {
    const member = await createMember(db);

    expect(await activeAccountKind(db, member.authUserId)).toBe("member");
  });

  it("スタッフは admin を返す", async () => {
    const staff = await createStaff(db);

    expect(await activeAccountKind(db, staff.authUserId)).toBe("admin");
  });

  it("退会した会員は null を返す", async () => {
    const member = await createMember(db);
    const { error } = await db
      .from("members")
      .update({ withdrawn_at: new Date().toISOString() })
      .eq("id", member.memberId);
    if (error) {
      throw error;
    }

    expect(await activeAccountKind(db, member.authUserId)).toBeNull();
  });

  it("外したスタッフは null を返す", async () => {
    const removed = await createStaff(db, { removed: true });

    expect(await activeAccountKind(db, removed.authUserId)).toBeNull();
  });
});
