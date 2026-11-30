import { afterAll, describe, expect, it } from "vitest";

import { createAuthUser } from "../../../tests/support/account-fixtures";
import { findLocalMails } from "../../../tests/support/mailbox";
import { createTestSupabase } from "../../../tests/support/supabase";

// Supabase Auth が、自分でメールを送らないこと(基本設計書の AUTH-003、AUTH-021)を、ローカルの Supabase で確かめる(TST-004)。
// supabase/config.toml の Send Email Hook の設定と、マイグレーションの関数(auth_send_email_hook)が外れると、
// Supabase Auth は、ローカルのメールサーバーにメールを送り、このテストが通らなくなる。

const db = createTestSupabase();
const authUserIds: string[] = [];

afterAll(async () => {
  for (const id of authUserIds) {
    await db.auth.admin.deleteUser(id);
  }
});

describe("Supabase Auth のメール", () => {
  it("サイトを通さずにパスワードの再設定のメールを頼まれても、Supabase Auth はメールを送らない", async ({
    skip,
  }) => {
    const { authUserId, email } = await createAuthUser(db);
    authUserIds.push(authUserId);

    const { error } = await db.auth.resetPasswordForEmail(email);

    // Supabase Auth は、Hook を呼ぶ回数も、1時間あたりのメールの数(supabase/config.toml の email_sent)で制限する。
    // 制限にかかった回は、Hook が呼ばれず、何も確かめられないため、飛ばす。起動した直後の Supabase(CI)では、かからない。
    if (error?.code === "over_email_send_rate_limit") {
      skip(
        "Supabase Auth のメールの数の制限にかかったため、確かめていない(npx supabase stop のあと、起動し直すと確かめられる)",
      );
    }
    expect(error).toBeNull();
    expect(await findLocalMails(email)).toEqual([]);
  });
});
