import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  createMember,
  testLinkTokenSecret,
} from "../../../tests/support/account-fixtures";
import {
  createTestSupabase,
  createTestUserClient,
} from "../../../tests/support/supabase";

import { logIn, type LoginDeps } from "./login";
import {
  addMemberAddress,
  deleteMemberAddress,
  listMemberAddresses,
  MEMBER_ADDRESS_LIMIT,
  type MemberAddressValue,
  setDefaultMemberAddress,
  updateMemberAddress,
  validateMemberAddress,
} from "./member-addresses";

// 送り先の住所(FR-153、FR-154)を、ローカルの Supabase に接続して確かめる(TST-004)。
// どのテストも、そのテストが作った記録だけを使う(TST-023)。
// ログインは、Supabase の認証の回数の制限(supabase/config.toml の token_refresh)に数えられるため、
// 1つのテストで1回にする。

const db = createTestSupabase();
const password = "correct-horse-battery";
const deps = { createUserClient: createTestUserClient };

const loginDeps: LoginDeps = {
  createAuthClient: () => createTestSupabase(),
  db,
  createUserClient: createTestUserClient,
  linkTokenSecret: testLinkTokenSecret,
  now: () => new Date(),
  newId: randomUUID,
};

async function loggedInMember(): Promise<string> {
  const member = await createMember(db, { password });
  const result = await logIn(loginDeps, { email: member.email, password });
  if (result.status !== "logged_in") {
    throw new Error(`ログインできませんでした: ${result.status}`);
  }
  return result.tokens.accessToken;
}

function address(
  recipientName: string,
  overrides: Partial<MemberAddressValue> = {},
): MemberAddressValue {
  return {
    recipientName,
    postalCode: "1000001",
    prefectureCode: 13,
    addressLine: "千代田区千代田1-1",
    building: null,
    phone: "0312345678",
    makeDefault: false,
    ...overrides,
  };
}

async function idOf(accessToken: string, recipientName: string) {
  const list = await listMemberAddresses(deps, accessToken);
  const found = list?.find((item) => item.recipientName === recipientName);
  if (!found) {
    throw new Error(`住所がありません: ${recipientName}`);
  }
  return found.id;
}

describe("validateMemberAddress", () => {
  const input = {
    recipientName: " 山田 花子 ",
    postalCode: "１００－０００１",
    prefectureCode: "13",
    addressLine: " 千代田区千代田1-1 ",
    building: " ",
    phone: "03-1234-5678",
    makeDefault: true,
  };

  it.each([
    ["recipientName", 50],
    ["addressLine", 100],
    ["building", 100],
  ] as const)(
    "%s は、サロゲートペアの文字を1文字と数え、上限の長さちょうどなら受け付ける(データベースの char_length と同じ)",
    (field, max) => {
      expect(
        validateMemberAddress({ ...input, [field]: "𠮷".repeat(max) }).ok,
      ).toBe(true);
    },
  );

  it("前後の空白を外し、郵便番号と電話番号を数字だけにし、空の建物名を null にする", () => {
    expect(validateMemberAddress(input)).toEqual({
      ok: true,
      value: {
        recipientName: "山田 花子",
        postalCode: "1000001",
        prefectureCode: 13,
        addressLine: "千代田区千代田1-1",
        building: null,
        phone: "0312345678",
        makeDefault: true,
      },
    });
  });

  it("国番号付きの電話番号(+81)を、0で始まる国内の形に直す", () => {
    for (const phone of [
      "+818012345678",
      "+81 80-1234-5678",
      "+81(0)80-1234-5678",
      "＋８１ ８０ １２３４ ５６７８",
    ]) {
      const result = validateMemberAddress({ ...input, phone });
      expect(result.ok && result.value.phone).toBe("08012345678");
    }
  });

  it("誤りを項目ごとに返す", () => {
    expect(
      validateMemberAddress({
        ...input,
        recipientName: "あ".repeat(51),
        postalCode: "123456",
        prefectureCode: "48",
        addressLine: "",
        building: "あ".repeat(101),
        phone: "1234567890",
      }),
    ).toEqual({
      ok: false,
      errors: {
        recipientName: "too_long",
        postalCode: "postal_code_invalid",
        prefectureCode: "prefecture_invalid",
        addressLine: "required",
        building: "too_long",
        phone: "phone_invalid",
      },
    });
  });
});

describe("送り先の住所", () => {
  it("複数保存し、更新し、消せる(FR-153)", async () => {
    const accessToken = await loggedInMember();

    expect(
      await addMemberAddress(deps, accessToken, address("自宅")),
    ).toMatchObject({ status: "saved" });
    expect(
      await addMemberAddress(
        deps,
        accessToken,
        address("実家", { prefectureCode: 47, building: "ハイツ101" }),
      ),
    ).toMatchObject({ status: "saved" });

    const homeId = await idOf(accessToken, "自宅");
    expect(
      await updateMemberAddress(
        deps,
        accessToken,
        homeId,
        address("自宅(新)", { postalCode: "0600001", prefectureCode: 1 }),
      ),
    ).toEqual({ status: "saved", addressId: homeId });

    const parentsId = await idOf(accessToken, "実家");
    expect(await deleteMemberAddress(deps, accessToken, parentsId)).toEqual({
      status: "saved",
      addressId: parentsId,
    });

    expect(await listMemberAddresses(deps, accessToken)).toEqual([
      {
        id: homeId,
        recipientName: "自宅(新)",
        postalCode: "0600001",
        prefectureCode: 1,
        addressLine: "千代田区千代田1-1",
        building: null,
        phone: "0312345678",
        isDefault: false,
      },
    ]);
  });

  it("いつもの送り先は1つで、替えると前のものが外れ、一覧の先頭に来る(FR-154)", async () => {
    const accessToken = await loggedInMember();
    await addMemberAddress(
      deps,
      accessToken,
      address("自宅", { makeDefault: true }),
    );
    await addMemberAddress(deps, accessToken, address("実家"));

    const parentsId = await idOf(accessToken, "実家");
    await setDefaultMemberAddress(deps, accessToken, parentsId);

    const list = await listMemberAddresses(deps, accessToken);
    expect(list?.map((item) => [item.recipientName, item.isDefault])).toEqual([
      ["実家", true],
      ["自宅", false],
    ]);
  });

  it("いつもの送り先を消すと、いつもの送り先なしになり、ほかの住所を選ばない", async () => {
    const accessToken = await loggedInMember();
    await addMemberAddress(
      deps,
      accessToken,
      address("自宅", { makeDefault: true }),
    );
    await addMemberAddress(deps, accessToken, address("実家"));

    await deleteMemberAddress(
      deps,
      accessToken,
      await idOf(accessToken, "自宅"),
    );

    const list = await listMemberAddresses(deps, accessToken);
    expect(list?.map((item) => item.isDefault)).toEqual([false]);
  });

  it("更新でチェックを外すと、いつもの送り先なしになる", async () => {
    const accessToken = await loggedInMember();
    await addMemberAddress(
      deps,
      accessToken,
      address("自宅", { makeDefault: true }),
    );
    const homeId = await idOf(accessToken, "自宅");

    await updateMemberAddress(deps, accessToken, homeId, address("自宅"));

    const list = await listMemberAddresses(deps, accessToken);
    expect(list?.map((item) => item.isDefault)).toEqual([false]);
  });

  it("20件あるときは、保存しない", async () => {
    expect(MEMBER_ADDRESS_LIMIT).toBe(20);
    const accessToken = await loggedInMember();
    for (let index = 0; index < MEMBER_ADDRESS_LIMIT; index += 1) {
      await addMemberAddress(deps, accessToken, address(`住所${index}`));
    }

    expect(
      await addMemberAddress(deps, accessToken, address("21件目")),
    ).toEqual({ status: "limit_reached" });
    expect(await listMemberAddresses(deps, accessToken)).toHaveLength(
      MEMBER_ADDRESS_LIMIT,
    );
  });

  it("ほかの画面で消された住所は、更新も削除もいつもの送り先にもできない", async () => {
    const accessToken = await loggedInMember();
    await addMemberAddress(deps, accessToken, address("自宅"));
    const homeId = await idOf(accessToken, "自宅");
    await deleteMemberAddress(deps, accessToken, homeId);

    expect(
      await updateMemberAddress(deps, accessToken, homeId, address("自宅")),
    ).toEqual({ status: "not_found" });
    expect(await deleteMemberAddress(deps, accessToken, homeId)).toEqual({
      status: "not_found",
    });
    expect(await setDefaultMemberAddress(deps, accessToken, homeId)).toEqual({
      status: "not_found",
    });
  });

  it("ほかの会員の住所は、読めず、書き換えられない", async () => {
    const owner = await loggedInMember();
    await addMemberAddress(deps, owner, address("持ち主"));
    const ownerAddressId = await idOf(owner, "持ち主");
    const other = await loggedInMember();

    expect(await listMemberAddresses(deps, other)).toEqual([]);
    expect(await deleteMemberAddress(deps, other, ownerAddressId)).toEqual({
      status: "not_found",
    });
    expect(await listMemberAddresses(deps, owner)).toHaveLength(1);
  });
});
