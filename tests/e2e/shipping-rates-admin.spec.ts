import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";

import {
  type Admin,
  createMember,
  createStaff,
} from "../support/account-fixtures";
import { enrollFirstFactor, logInAsMember } from "../support/e2e-member";
import { createTestSupabase } from "../support/supabase";

// 管理者が、運賃表の管理(SCR-050)で、地域と都道府県、箱のサイズ、送料を登録し、更新する流れを、本番と同じビルドで、
// 画面から確かめる(基本設計書の TST-003。FR-029)。
// 管理者は、スタッフで作る(TST-023)。運賃表は、すべてのテストで1つのため、名前に、このテストだけの印を付け、
// 都道府県は、このテストだけが使う県で確かめる。ほかのテストが作った地域と箱のサイズには、触らない。

test.use({ actionTimeout: 10_000 });

const password = "correct-horse-battery";

// 文で探すときは、表示しているページの main の中だけを探す(Next.js は、前のページを隠したまま残す)。
function visibleMain(page: Page) {
  return page.getByRole("main");
}

// 管理者の入口でログインし、手段を登録するためのリンクから最初の手段を登録して、2段階目を終える。
async function signInAsAdmin(page: Page, admin: Admin): Promise<void> {
  await page.goto("/admin/login");
  await page.getByLabel("メールアドレス").fill(admin.email);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログインする" }).click();
  await expect(page).toHaveURL(/\/second-factor$/);
  await enrollFirstFactor(page, admin.email);
  await page.getByRole("link", { name: "サイトに戻る" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

// ボタンを押し、Server Action の応答が返るまで待つ。同じ結果の URL に続けて戻る操作があり、URL だけでは、
// 操作が終わったことを確かめられないためである。このあとで、その操作で変わった表示を確かめる。
async function submit(page: Page, buttonName: string): Promise<void> {
  const done = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().includes("/admin/shipping-rates"),
  );
  await visibleMain(page).getByRole("button", { name: buttonName }).click();
  await done;
}

test("スタッフは、運賃表の管理で、地域、都道府県、箱のサイズ、送料を登録し、更新し、消せる(FR-029)", async ({
  page,
}) => {
  const db = createTestSupabase();
  const staff = await createStaff(db, { password });
  const mark = randomUUID().slice(0, 8);
  const zoneA = `地域A-${mark}`;
  const zoneB = `地域B-${mark}`;
  const boxSize = `箱-${mark}`;
  await signInAsAdmin(page, staff);

  await page.getByRole("link", { name: "運賃表の管理" }).click();
  await expect(page).toHaveURL(/\/admin\/shipping-rates$/);
  const main = visibleMain(page);

  // 地域を2つ足す。
  for (const [name, order] of [
    [zoneA, "901"],
    [zoneB, "902"],
  ] as const) {
    await main.getByLabel("新しい地域の名前").fill(name);
    await main
      .getByRole("form", { name: "地域を足す" })
      .getByLabel("並び順")
      .fill(order);
    await submit(page, "地域を足す");
    await expect(page).toHaveURL(/\?result=zone_saved$/);
    await expect(main.getByText("地域を保存しました。")).toBeVisible();
    await expect(
      main.getByRole("button", { name: `${name}を消す` }),
    ).toBeVisible();
  }

  // 同じ名前の地域は、足せない。
  await main.getByLabel("新しい地域の名前").fill(zoneA);
  await main
    .getByRole("form", { name: "地域を足す" })
    .getByLabel("並び順")
    .fill("903");
  await submit(page, "地域を足す");
  await expect(page).toHaveURL(/\?result=zone_duplicate$/);
  await expect(main.getByRole("alert")).toContainText(
    "同じ名前の地域があります。保存していません。",
  );

  // 都道府県(沖縄県)を、地域Aに入れる。読み込み直しても、選んだ地域が出る。
  const okinawa = main.getByLabel("沖縄県", { exact: true });
  await okinawa.selectOption({ label: zoneA });
  await submit(page, "都道府県の地域を保存する");
  await expect(page).toHaveURL(/\?result=prefectures_saved$/);
  await page.reload();
  await expect(
    okinawa.locator("option:checked"),
    "保存した地域が選ばれている",
  ).toHaveText(zoneA);

  // 都道府県が入っている地域は、消せない。
  await submit(page, `${zoneA}を消す`);
  await expect(page).toHaveURL(/\?result=zone_in_use$/);
  // 同じ文が、節の説明にもあるため、結果の知らせ(alert)の中で探す。
  await expect(main.getByRole("alert")).toContainText(
    "都道府県が入っている地域は、消せません。",
  );
  await expect(
    main.getByRole("button", { name: `${zoneA}を消す` }),
  ).toHaveCount(1);

  // 箱のサイズを足す。
  await main.getByLabel("新しい箱のサイズの名前").fill(boxSize);
  await main
    .getByRole("form", { name: "箱のサイズを足す" })
    .getByLabel("並び順")
    .fill("901");
  await submit(page, "箱のサイズを足す");
  await expect(page).toHaveURL(/\?result=box_size_saved$/);
  await expect(
    main.getByRole("button", { name: `${boxSize}を消す` }),
  ).toBeVisible();

  // 送料を入れて保存する。入れなかった組み合わせは、空のまま残る。
  const rateAB = main.getByLabel(
    `${boxSize}、${zoneA}から${zoneB}への送料(円)`,
  );
  const rateBA = main.getByLabel(
    `${boxSize}、${zoneB}から${zoneA}への送料(円)`,
  );
  await rateAB.fill("1200");
  await submit(page, `${boxSize}の送料を保存する`);
  await expect(page).toHaveURL(/\?result=rates_saved$/);
  await expect(main.getByText("送料を保存しました。")).toBeVisible();
  await page.reload();
  await expect(rateAB).toHaveValue("1200");
  await expect(rateBA).toHaveValue("");

  // 送料を変える。
  await rateAB.fill("0");
  await rateBA.fill("99999");
  await submit(page, `${boxSize}の送料を保存する`);
  await expect(page).toHaveURL(/\?result=rates_saved$/);
  await page.reload();
  await expect(rateAB).toHaveValue("0");
  await expect(rateBA).toHaveValue("99999");

  // 送料が入っている箱のサイズは、消せない。
  await submit(page, `${boxSize}を消す`);
  await expect(page).toHaveURL(/\?result=box_size_in_use$/);
  // 同じ文が、節の説明にもあるため、結果の知らせ(alert)の中で探す。
  await expect(main.getByRole("alert")).toContainText(
    "送料が入っている箱のサイズは、消せません。",
  );

  // 地域の名前を変える。送料の表の見出しも変わる。
  const renamed = `地域B2-${mark}`;
  await main
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: `${zoneB}を保存する` }) })
    .getByLabel("地域の名前")
    .fill(renamed);
  await submit(page, `${zoneB}を保存する`);
  await expect(page).toHaveURL(/\?result=zone_saved$/);
  await expect(
    main.getByLabel(`${boxSize}、${zoneA}から${renamed}への送料(円)`),
  ).toHaveValue("0");

  // 片付ける。送料を空にして箱のサイズを消し、都道府県を外して地域を消す。
  await main
    .getByLabel(`${boxSize}、${zoneA}から${renamed}への送料(円)`)
    .fill("");
  await main
    .getByLabel(`${boxSize}、${renamed}から${zoneA}への送料(円)`)
    .fill("");
  await submit(page, `${boxSize}の送料を保存する`);
  await expect(page).toHaveURL(/\?result=rates_saved$/);
  await submit(page, `${boxSize}を消す`);
  await expect(page).toHaveURL(/\?result=box_size_deleted$/);
  await expect(
    main.getByRole("button", { name: `${boxSize}を消す` }),
  ).toHaveCount(0);

  await okinawa.selectOption({ label: "入れない" });
  await submit(page, "都道府県の地域を保存する");
  await expect(page).toHaveURL(/\?result=prefectures_saved$/);
  await expect(main.getByTestId("unassigned-prefectures")).toContainText(
    "沖縄県",
  );
  for (const name of [zoneA, renamed]) {
    await submit(page, `${name}を消す`);
    await expect(page).toHaveURL(/\?result=zone_deleted$/);
    await expect(
      main.getByRole("button", { name: `${name}を消す` }),
    ).toHaveCount(0);
  }
});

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
