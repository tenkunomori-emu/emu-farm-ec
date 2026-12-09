import { expect, test } from "@playwright/test";

import { createMember } from "../support/account-fixtures";
import { logInAsMember } from "../support/e2e-member";
import { createTestSupabase } from "../support/supabase";

// 管理者でない人が、運賃表の管理(SCR-050)を開けないことを、本番と同じビルドで、画面から確かめる(基本設計書の TST-003)。
// 運賃表を書き換える流れは、すべての記録に関わるため、tests/e2e/producer-detail.serial.spec.ts で確かめる(TST-023)。

test.use({ actionTimeout: 10_000 });

const password = "correct-horse-battery";

test("ログインしていない人と会員は、運賃表の管理を開けない(AUTH-030、AUTH-039)", async ({
  page,
}) => {
  const member = await createMember(createTestSupabase(), { password });

  await page.goto("/admin/shipping-rates");
  await expect(page).toHaveURL(/\/admin\/login$/);

  await logInAsMember(page, member.email, password);
  await page.goto("/admin/shipping-rates");
  await expect(page).toHaveURL(/\/admin\/login$/);
  await expect(page.getByRole("heading", { name: "運賃表の管理" })).toHaveCount(
    0,
  );
});
