import { describe, expect, it, vi } from "vitest";

import type { SignedInAccount } from "../account";

import {
  deleteShippingBoxSize,
  deleteShippingZone,
  getShippingTable,
  replaceShippingRates,
  replaceShippingZonePrefectures,
  saveShippingBoxSize,
  saveShippingZone,
  type ShippingTableReadDeps,
  type ShippingTableWriteDeps,
} from "./shipping-table";

// 運賃表の管理(SCR-050。FR-029)の、モジュールの分岐を確かめる。
// データベースを置き換え、入力の確かめと、データベースの関数が返した結果を、画面に返す結果へ分ける処理を、1つずつ確かめる。
// データベースの関数が、実際にその結果を返すこと(管理者だけが変えられること、表の決まり)は、
// pgTAP のテスト(supabase/tests/database/shipping_table.test.sql)と E2E テストで確かめている。

const ACCESS_TOKEN = "access-token";
const ZONE_A = "40000000-0000-4000-8000-000000000001";
const ZONE_B = "40000000-0000-4000-8000-000000000002";
const BOX = "50000000-0000-4000-8000-000000000001";

const admin: SignedInAccount = {
  sessionId: "10000000-0000-4000-8000-0000000000a1",
  authUserId: "00000000-0000-4000-8000-0000000000a1",
  email: "staff@example.com",
  emailKey: "\\x00",
  accountKind: "admin",
};
const member: SignedInAccount = { ...admin, accountKind: "member" };

const session = {
  p_session_id: admin.sessionId,
  p_auth_user_id: admin.authUserId,
};

// 書き込みの関数の呼び出しを置き換える。data を結果として返し、呼ばれた名前と引数を残す。
function writeDeps(
  data: unknown,
  account: SignedInAccount | null = admin,
  error: unknown = null,
) {
  const rpc = vi.fn(() => Promise.resolve({ data, error }));
  const deps = {
    db: { rpc },
    getSignedInAccount: vi.fn(() => Promise.resolve(account)),
  } as unknown as ShippingTableWriteDeps;
  return { deps, rpc };
}

describe("地域と箱のサイズの保存", () => {
  it("地域を足すときは、前後の空白を除いた名前と、数に直した並び順を渡し、id は null にする", async () => {
    const { deps, rpc } = writeDeps("saved");
    await expect(
      saveShippingZone(deps, ACCESS_TOKEN, {
        id: null,
        name: " 関東 ",
        sortOrder: " 10 ",
      }),
    ).resolves.toEqual({ status: "saved" });
    expect(rpc).toHaveBeenCalledWith("product_save_shipping_zone", {
      ...session,
      p_zone_id: null,
      p_name: "関東",
      p_sort_order: 10,
    });
  });

  it("箱のサイズを変えるときは、その id を渡す", async () => {
    const { deps, rpc } = writeDeps("saved");
    await saveShippingBoxSize(deps, ACCESS_TOKEN, {
      id: BOX,
      name: "60サイズ",
      sortOrder: "0",
    });
    expect(rpc).toHaveBeenCalledWith("product_save_shipping_box_size", {
      ...session,
      p_box_size_id: BOX,
      p_name: "60サイズ",
      p_sort_order: 0,
    });
  });

  it.each([
    ["名前が空", { id: null, name: "  ", sortOrder: "1" }],
    ["名前が31文字", { id: null, name: "あ".repeat(31), sortOrder: "1" }],
    ["並び順が空", { id: null, name: "関東", sortOrder: "" }],
    ["並び順が4桁", { id: null, name: "関東", sortOrder: "1000" }],
    ["並び順が負の数", { id: null, name: "関東", sortOrder: "-1" }],
    ["並び順が小数", { id: null, name: "関東", sortOrder: "1.5" }],
  ])("%s のときは、データベースを呼ばずに invalid を返す", async (_, input) => {
    for (const save of [saveShippingZone, saveShippingBoxSize]) {
      const { deps, rpc } = writeDeps("saved");
      await expect(save(deps, ACCESS_TOKEN, input)).resolves.toEqual({
        status: "invalid",
      });
      expect(rpc).not.toHaveBeenCalled();
    }
  });

  it("名前は、30文字まで受け付ける(文字の数は、コードポイントで数える)", async () => {
    const { deps, rpc } = writeDeps("saved");
    await expect(
      saveShippingZone(deps, ACCESS_TOKEN, {
        id: null,
        name: "𠮷".repeat(30),
        sortOrder: "999",
      }),
    ).resolves.toEqual({ status: "saved" });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("id の形が違うときは、データベースを呼ばずに not_found を返す", async () => {
    for (const save of [saveShippingZone, saveShippingBoxSize]) {
      const { deps, rpc } = writeDeps("saved");
      await expect(
        save(deps, ACCESS_TOKEN, { id: "x", name: "関東", sortOrder: "1" }),
      ).resolves.toEqual({ status: "not_found" });
      expect(rpc).not.toHaveBeenCalled();
    }
  });

  it.each([
    ["saved", "saved"],
    ["invalid", "invalid"],
    ["duplicate", "duplicate"],
    ["not_found", "not_found"],
    ["rejected", "not_admin"],
  ])("データベースが %s を返したときは、%s を返す", async (data, status) => {
    for (const save of [saveShippingZone, saveShippingBoxSize]) {
      const { deps } = writeDeps(data);
      await expect(
        save(deps, ACCESS_TOKEN, { id: ZONE_A, name: "関東", sortOrder: "1" }),
      ).resolves.toEqual({ status });
    }
  });

  it("データベースが知らない結果を返したときは、誤りにする", async () => {
    const { deps } = writeDeps("deleted");
    await expect(
      saveShippingZone(deps, ACCESS_TOKEN, {
        id: null,
        name: "関東",
        sortOrder: "1",
      }),
    ).rejects.toThrow("運賃表を保存した結果が分かりません");
  });
});

describe("地域と箱のサイズを消す", () => {
  it.each([
    ["deleted", "deleted"],
    ["in_use", "in_use"],
    ["not_found", "not_found"],
    ["rejected", "not_admin"],
  ])("データベースが %s を返したときは、%s を返す", async (data, status) => {
    const zone = writeDeps(data);
    await expect(
      deleteShippingZone(zone.deps, ACCESS_TOKEN, ZONE_A),
    ).resolves.toEqual({ status });
    expect(zone.rpc).toHaveBeenCalledWith("product_delete_shipping_zone", {
      ...session,
      p_zone_id: ZONE_A,
    });
    const box = writeDeps(data);
    await expect(
      deleteShippingBoxSize(box.deps, ACCESS_TOKEN, BOX),
    ).resolves.toEqual({ status });
    expect(box.rpc).toHaveBeenCalledWith("product_delete_shipping_box_size", {
      ...session,
      p_box_size_id: BOX,
    });
  });

  it("id の形が違うときは、データベースを呼ばずに not_found を返す", async () => {
    for (const remove of [deleteShippingZone, deleteShippingBoxSize]) {
      const { deps, rpc } = writeDeps("deleted");
      await expect(remove(deps, ACCESS_TOKEN, "")).resolves.toEqual({
        status: "not_found",
      });
      expect(rpc).not.toHaveBeenCalled();
    }
  });

  it("データベースが知らない結果を返したときは、誤りにする", async () => {
    const { deps } = writeDeps("saved");
    await expect(
      deleteShippingZone(deps, ACCESS_TOKEN, ZONE_A),
    ).rejects.toThrow("運賃表から消した結果が分かりません");
  });
});

describe("都道府県が入る地域の置き換え", () => {
  it("地域を選んだ都道府県だけを渡す(選んでいない都道府県は、どの地域にも入れない)", async () => {
    const { deps, rpc } = writeDeps("saved");
    await expect(
      replaceShippingZonePrefectures(deps, ACCESS_TOKEN, [
        { prefectureCode: 1, zoneId: "" },
        { prefectureCode: 13, zoneId: ZONE_A },
        { prefectureCode: 47, zoneId: ZONE_B },
      ]),
    ).resolves.toEqual({ status: "saved" });
    expect(rpc).toHaveBeenCalledWith(
      "product_replace_shipping_zone_prefectures",
      {
        ...session,
        p_assignments: [
          { prefecture_code: 13, zone_id: ZONE_A },
          { prefecture_code: 47, zone_id: ZONE_B },
        ],
      },
    );
  });

  it.each([
    [
      "同じ都道府県が2回ある",
      [
        { prefectureCode: 13, zoneId: ZONE_A },
        { prefectureCode: 13, zoneId: ZONE_B },
      ],
    ],
    ["都道府県の番号が0", [{ prefectureCode: 0, zoneId: ZONE_A }]],
    ["都道府県の番号が48", [{ prefectureCode: 48, zoneId: ZONE_A }]],
    ["都道府県の番号が整数でない", [{ prefectureCode: 1.5, zoneId: ZONE_A }]],
    ["地域の id の形が違う", [{ prefectureCode: 13, zoneId: "x" }]],
  ])(
    "%s ときは、データベースを呼ばずに invalid を返す",
    async (_, assignments) => {
      const { deps, rpc } = writeDeps("saved");
      await expect(
        replaceShippingZonePrefectures(deps, ACCESS_TOKEN, assignments),
      ).resolves.toEqual({ status: "invalid" });
      expect(rpc).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["invalid", "invalid"],
    ["rejected", "not_admin"],
  ])("データベースが %s を返したときは、%s を返す", async (data, status) => {
    const { deps } = writeDeps(data);
    await expect(
      replaceShippingZonePrefectures(deps, ACCESS_TOKEN, []),
    ).resolves.toEqual({ status });
  });
});

describe("送料の置き換え", () => {
  it("額を入れた組み合わせだけを、数に直して渡す(空の組み合わせは、行を持たない)", async () => {
    const { deps, rpc } = writeDeps("saved");
    await expect(
      replaceShippingRates(deps, ACCESS_TOKEN, BOX, [
        { fromZoneId: ZONE_A, toZoneId: ZONE_A, amount: "0" },
        { fromZoneId: ZONE_A, toZoneId: ZONE_B, amount: " 99999 " },
        { fromZoneId: ZONE_B, toZoneId: ZONE_A, amount: "" },
        { fromZoneId: ZONE_B, toZoneId: ZONE_B, amount: "  " },
      ]),
    ).resolves.toEqual({ status: "saved" });
    expect(rpc).toHaveBeenCalledWith("product_replace_shipping_rates", {
      ...session,
      p_box_size_id: BOX,
      p_rates: [
        { from_zone_id: ZONE_A, to_zone_id: ZONE_A, amount: 0 },
        { from_zone_id: ZONE_A, to_zone_id: ZONE_B, amount: 99999 },
      ],
    });
  });

  it.each([
    ["額が6桁", "100000"],
    ["額が負の数", "-1"],
    ["額が小数", "100.5"],
    ["額に桁区切りがある", "1,200"],
    ["額が全角の数字", "１２００"],
    ["額が数でない", "abc"],
  ])("%s ときは、データベースを呼ばずに invalid を返す", async (_, amount) => {
    const { deps, rpc } = writeDeps("saved");
    await expect(
      replaceShippingRates(deps, ACCESS_TOKEN, BOX, [
        { fromZoneId: ZONE_A, toZoneId: ZONE_B, amount: "1200" },
        { fromZoneId: ZONE_B, toZoneId: ZONE_A, amount },
      ]),
    ).resolves.toEqual({ status: "invalid" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("同じ組み合わせが2回あるときと、地域の id の形が違うときは、invalid を返す", async () => {
    const duplicated = writeDeps("saved");
    await expect(
      replaceShippingRates(duplicated.deps, ACCESS_TOKEN, BOX, [
        { fromZoneId: ZONE_A, toZoneId: ZONE_B, amount: "1" },
        { fromZoneId: ZONE_A, toZoneId: ZONE_B, amount: "2" },
      ]),
    ).resolves.toEqual({ status: "invalid" });
    expect(duplicated.rpc).not.toHaveBeenCalled();

    for (const entry of [
      { fromZoneId: "x", toZoneId: ZONE_B, amount: "1" },
      { fromZoneId: ZONE_A, toZoneId: "x", amount: "1" },
    ]) {
      const malformed = writeDeps("saved");
      await expect(
        replaceShippingRates(malformed.deps, ACCESS_TOKEN, BOX, [entry]),
      ).resolves.toEqual({ status: "invalid" });
      expect(malformed.rpc).not.toHaveBeenCalled();
    }
  });

  it("箱のサイズの id の形が違うときは、データベースを呼ばずに not_found を返す", async () => {
    const { deps, rpc } = writeDeps("saved");
    await expect(
      replaceShippingRates(deps, ACCESS_TOKEN, "x", []),
    ).resolves.toEqual({ status: "not_found" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["invalid", "invalid"],
    ["not_found", "not_found"],
    ["rejected", "not_admin"],
  ])("データベースが %s を返したときは、%s を返す", async (data, status) => {
    const { deps } = writeDeps(data);
    await expect(
      replaceShippingRates(deps, ACCESS_TOKEN, BOX, []),
    ).resolves.toEqual({ status });
  });

  it("データベースが知らない結果を返したときは、誤りにする", async () => {
    const { deps } = writeDeps("deleted");
    await expect(
      replaceShippingRates(deps, ACCESS_TOKEN, BOX, []),
    ).rejects.toThrow("運賃表を置き換えた結果が分かりません");
  });
});

describe("管理者でない人の書き込み", () => {
  const calls: [string, (deps: ShippingTableWriteDeps) => Promise<unknown>][] =
    [
      [
        "地域の保存",
        (deps) =>
          saveShippingZone(deps, ACCESS_TOKEN, {
            id: null,
            name: "関東",
            sortOrder: "1",
          }),
      ],
      ["地域を消す", (deps) => deleteShippingZone(deps, ACCESS_TOKEN, ZONE_A)],
      [
        "都道府県が入る地域の置き換え",
        (deps) => replaceShippingZonePrefectures(deps, ACCESS_TOKEN, []),
      ],
      [
        "箱のサイズの保存",
        (deps) =>
          saveShippingBoxSize(deps, ACCESS_TOKEN, {
            id: null,
            name: "60サイズ",
            sortOrder: "1",
          }),
      ],
      [
        "箱のサイズを消す",
        (deps) => deleteShippingBoxSize(deps, ACCESS_TOKEN, BOX),
      ],
      [
        "送料の置き換え",
        (deps) => replaceShippingRates(deps, ACCESS_TOKEN, BOX, []),
      ],
    ];

  it.each(calls)(
    "%s は、ログインしていない人と会員では、データベースを呼ばずに not_admin を返す",
    async (_, call) => {
      for (const account of [null, member]) {
        const { deps, rpc } = writeDeps("saved", account);
        await expect(call(deps)).resolves.toEqual({ status: "not_admin" });
        expect(rpc).not.toHaveBeenCalled();
      }
    },
  );

  it.each(calls)(
    "%s は、データベースが誤りを返したときは、そのまま誤りにする",
    async (_, call) => {
      const failure = new Error("database is down");
      const { deps } = writeDeps(null, admin, failure);
      await expect(call(deps)).rejects.toBe(failure);
    },
  );
});

describe("運賃表を読む", () => {
  // 表の読み取りを置き換える。表の名前ごとに、行を返す。
  function readDeps(
    tables: Record<string, { data: unknown; error: unknown }>,
  ): ShippingTableReadDeps {
    return {
      createPublicClient: () =>
        ({
          from: (name: string) => ({
            select: () => Promise.resolve(tables[name]),
          }),
        }) as unknown as ReturnType<
          ShippingTableReadDeps["createPublicClient"]
        >,
    };
  }

  const rows = {
    shipping_zones: {
      data: [
        { id: ZONE_B, name: "関西", sort_order: 2 },
        { id: ZONE_A, name: "関東", sort_order: 1 },
      ],
      error: null,
    },
    shipping_zone_prefectures: {
      data: [
        { prefecture_code: 14, zone_id: ZONE_A },
        { prefecture_code: 27, zone_id: ZONE_B },
        { prefecture_code: 13, zone_id: ZONE_A },
      ],
      error: null,
    },
    shipping_box_sizes: {
      data: [
        { id: BOX, name: "80サイズ", sort_order: 5 },
        { id: ZONE_A, name: "60サイズ", sort_order: 5 },
      ],
      error: null,
    },
    shipping_rates: {
      data: [
        {
          box_size_id: BOX,
          from_zone_id: ZONE_A,
          to_zone_id: ZONE_B,
          amount: 0,
        },
      ],
      error: null,
    },
  };

  it("地域と箱のサイズを、並び順、名前の順に並べ、地域に入っている都道府県と、入っていない都道府県を返す", async () => {
    const table = await getShippingTable(readDeps(rows));
    expect(table.zones).toEqual([
      { id: ZONE_A, name: "関東", sortOrder: 1, prefectureCodes: [13, 14] },
      { id: ZONE_B, name: "関西", sortOrder: 2, prefectureCodes: [27] },
    ]);
    expect(table.boxSizes.map((boxSize) => boxSize.name)).toEqual([
      "60サイズ",
      "80サイズ",
    ]);
    expect(table.rates).toEqual([
      { boxSizeId: BOX, fromZoneId: ZONE_A, toZoneId: ZONE_B, amount: 0 },
    ]);
    expect(table.unassignedPrefectureCodes).toHaveLength(44);
    expect(table.unassignedPrefectureCodes).not.toContain(13);
    expect(table.unassignedPrefectureCodes).toContain(47);
  });

  it.each([
    "shipping_zones",
    "shipping_zone_prefectures",
    "shipping_box_sizes",
    "shipping_rates",
  ] as const)("%s を読めなかったときは、誤りにする", async (name) => {
    const failure = new Error("database is down");
    await expect(
      getShippingTable(
        readDeps({ ...rows, [name]: { data: null, error: failure } }),
      ),
    ).rejects.toBe(failure);
  });
});
