import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import type { SignedInAccount } from "../account";

import {
  formatShippingRateCsv,
  parseShippingRateCsv,
} from "./shipping-rate-csv";
import {
  checkShippingRateCsv,
  getShippingRateTable,
  importShippingRateTable,
  type ShippingRateTableImportDeps,
  type ShippingRateTableReadDeps,
  todayInJapan,
} from "./shipping-rate-table";

// 運賃表の読み取りと取り込み(SCR-050。FR-029、FR-030)の、モジュールの分岐を確かめる。
// データベースを置き換え、渡す値と、データベースの関数が返した値を画面に返す結果へ分ける処理を、1つずつ確かめる。
// データベースの関数が、実際にその結果を返すこと(管理者だけが取り込めること、表の決まり)は、
// pgTAP のテスト(supabase/tests/database/shipping_rate_table.test.sql)と E2E テストで確かめている。

const initialCsv = readFileSync(
  "supabase/data/initial-shipping-rates.csv",
  "utf-8",
);
const TODAY = "2026-12-11";
const ACCESS_TOKEN = "access-token";

const admin: SignedInAccount = {
  sessionId: "10000000-0000-4000-8000-0000000000a1",
  authUserId: "00000000-0000-4000-8000-0000000000a1",
  email: "staff@example.com",
  emailKey: "\\x00",
  accountKind: "admin",
};
const member: SignedInAccount = { ...admin, accountKind: "member" };

function importDeps(data: unknown, account: SignedInAccount | null = admin) {
  const rpc = vi.fn(() => Promise.resolve({ data, error: null }));
  const deps = {
    db: { rpc },
    getSignedInAccount: vi.fn(() => Promise.resolve(account)),
    todayInJapan: () => TODAY,
  } as unknown as ShippingRateTableImportDeps;
  return { deps, rpc };
}

function readDeps(data: unknown, error: unknown = null) {
  const rpc = vi.fn(() => Promise.resolve({ data, error }));
  const deps = {
    createPublicClient: () => ({ rpc }),
  } as unknown as ShippingRateTableReadDeps;
  return { deps, rpc };
}

const SHIPPING_SIZE_ORDER = [60, 80, 100, 120, 140, 160, 180, 200];

// データベースの関数が返す形の運賃表。
function tableJson() {
  const content = parseShippingRateCsv(initialCsv);
  if (content.status !== "valid") {
    throw new Error("最初の運賃の CSV を読めませんでした");
  }
  return {
    content: content.content,
    json: {
      checked_on: "2026-12-11",
      imported_at: "2026-12-11T05:00:00+00:00",
      rates: content.content.rates.flatMap((bySize, from) =>
        bySize.flatMap((amounts, sizeIndex) =>
          amounts.map((amount, to) => [
            from + 1,
            to + 1,
            SHIPPING_SIZE_ORDER[sizeIndex],
            amount,
          ]),
        ),
      ),
      intra_prefecture_rates: content.content.intraPrefectureRates.flatMap(
        (amounts, from) =>
          amounts === null
            ? []
            : amounts.map((amount, sizeIndex) => [
                from + 1,
                SHIPPING_SIZE_ORDER[sizeIndex],
                amount,
              ]),
      ),
      cool_fees: [
        [60, 275],
        [80, 330],
        [100, 440],
        [120, 715],
      ],
    },
  };
}

describe("運賃表の読み取り", () => {
  it("ログインしていない人の立場で、運賃表の全体を1つの値で読む(FR-030)", async () => {
    const { content, json } = tableJson();
    const { deps, rpc } = readDeps(json);
    await expect(getShippingRateTable(deps)).resolves.toEqual({
      checkedOn: "2026-12-11",
      importedAt: "2026-12-11T05:00:00+00:00",
      content,
    });
    expect(rpc).toHaveBeenCalledWith("product_shipping_rate_table");
  });

  it("運賃は、発送元、送り先、サイズの組のとおりの位置に読む(発送元と送り先を取り違えない)", async () => {
    // 最初の運賃表は、どの組み合わせも「A 発 B あて」と「B 発 A あて」が同じ額のため、額をすべて違う値にして確かめる。
    const { json } = tableJson();
    const rates = json.rates.map(([from, to, size]) => [
      from,
      to,
      size,
      from * 1000 + to * 10 + SHIPPING_SIZE_ORDER.indexOf(size),
    ]);
    const { deps } = readDeps({ ...json, rates });
    const table = await getShippingRateTable(deps);
    // rates[発送元の番号 - 1][サイズの順][送り先の番号 - 1]。中部(7)発、関東(4)あての80サイズ(順の1)。
    expect(table.content.rates[6][1][3]).toBe(7041);
    // 関東(4)発、中部(7)あての80サイズ。
    expect(table.content.rates[3][1][6]).toBe(4071);
  });

  it("運賃が1件でも欠けているときは、誤りにする(誤った運賃で送料を求めないため)", async () => {
    const { json } = tableJson();
    const { deps } = readDeps({ ...json, rates: json.rates.slice(1) });
    await expect(getShippingRateTable(deps)).rejects.toThrow(
      "そろっていません",
    );
  });

  it("同一都道府県内運賃が、発送元の地域の一部のサイズだけのときは、誤りにする", async () => {
    const { json } = tableJson();
    const { deps } = readDeps({
      ...json,
      intra_prefecture_rates: json.intra_prefecture_rates.slice(1),
    });
    await expect(getShippingRateTable(deps)).rejects.toThrow(
      "そろっていません",
    );
  });

  it("運賃表がないとき、形が違うとき、地域やサイズが分からないときは、誤りにする", async () => {
    const { json } = tableJson();
    await expect(getShippingRateTable(readDeps(null).deps)).rejects.toThrow(
      "運賃表がありません",
    );
    await expect(
      getShippingRateTable(readDeps({ ...json, rates: "x" }).deps),
    ).rejects.toThrow("形が違います");
    await expect(
      getShippingRateTable(
        readDeps({ ...json, rates: [[13, 1, 60, 940], ...json.rates] }).deps,
      ),
    ).rejects.toThrow("地域が分かりません");
    await expect(
      getShippingRateTable(
        readDeps({ ...json, cool_fees: [[140, 1000], ...json.cool_fees] }).deps,
      ),
    ).rejects.toThrow("サイズが分かりません");
  });

  it("データベースが誤りを返したときは、そのまま投げる", async () => {
    const failure = new Error("connection refused");
    await expect(
      getShippingRateTable(readDeps(null, failure).deps),
    ).rejects.toBe(failure);
  });
});

describe("取り込む前の確かめ", () => {
  it("CSV と確かめた日が決まりに合うときは、中身を返す", () => {
    const result = checkShippingRateCsv(
      { todayInJapan: () => TODAY },
      initialCsv,
      ` ${TODAY} `,
    );
    expect(result.status).toBe("valid");
    expect(result).toMatchObject({ checkedOn: TODAY });
  });

  it("確かめた日が、日付でないとき、今日より後のときは、invalid_checked_on を返す", () => {
    for (const checkedOn of ["", "2026-12-12", "2026-02-30", "2026/12/11"]) {
      expect(
        checkShippingRateCsv(
          { todayInJapan: () => TODAY },
          initialCsv,
          checkedOn,
        ),
      ).toEqual({ status: "invalid_checked_on" });
    }
  });

  it("CSV が決まりに合わないときは、理由とともに invalid_csv を返す", () => {
    expect(
      checkShippingRateCsv({ todayInJapan: () => TODAY }, "x", TODAY),
    ).toMatchObject({ status: "invalid_csv", errors: [expect.any(String)] });
  });
});

describe("運賃表の取り込み", () => {
  it("この画面の管理者のログインの状態とともに、運賃1,152件、同一都道府県内運賃88件、クール宅急便の料金4件を渡す(FR-029)", async () => {
    const { deps, rpc } = importDeps("imported");
    await expect(
      importShippingRateTable(deps, ACCESS_TOKEN, initialCsv, TODAY),
    ).resolves.toEqual({ status: "imported" });
    expect(rpc).toHaveBeenCalledTimes(1);
    const [name, args] = rpc.mock.calls[0] as unknown as [
      string,
      {
        p_session_id: string;
        p_auth_user_id: string;
        p_checked_on: string;
        p_rates: unknown[];
        p_intra_prefecture_rates: unknown[];
        p_cool_fees: unknown[];
      },
    ];
    expect(name).toBe("product_import_shipping_rate_table");
    expect(args.p_session_id).toBe(admin.sessionId);
    expect(args.p_auth_user_id).toBe(admin.authUserId);
    expect(args.p_checked_on).toBe(TODAY);
    expect(args.p_rates).toHaveLength(1152);
    expect(args.p_rates).toContainEqual({
      from_region: 7,
      to_region: 4,
      size: 60,
      amount: 940,
    });
    expect(args.p_intra_prefecture_rates).toHaveLength(88);
    expect(args.p_intra_prefecture_rates).not.toContainEqual(
      expect.objectContaining({ from_region: 12 }),
    );
    expect(args.p_cool_fees).toEqual([
      { size: 60, amount: 275 },
      { size: 80, amount: 330 },
      { size: 100, amount: 440 },
      { size: 120, amount: 715 },
    ]);
  });

  it("運賃は、CSV の発送元、送り先、サイズのとおりの組で渡す(発送元と送り先を取り違えない)", async () => {
    // 最初の運賃表は、どの組み合わせも「A 発 B あて」と「B 発 A あて」が同じ額のため、額をすべて違う値にした CSV で確かめる。
    const { content } = tableJson();
    const csv = formatShippingRateCsv({
      ...content,
      rates: content.rates.map((bySize, from) =>
        bySize.map((amounts, sizeIndex) =>
          amounts.map((_, to) => (from + 1) * 1000 + (to + 1) * 10 + sizeIndex),
        ),
      ),
      // 同一都道府県内運賃も、発送元とサイズで額が違う値にする(沖縄発は空のまま)。
      intraPrefectureRates: content.intraPrefectureRates.map((amounts, from) =>
        amounts === null
          ? null
          : amounts.map((_, sizeIndex) => (from + 1) * 100 + sizeIndex),
      ),
    });
    const { deps, rpc } = importDeps("imported");
    await expect(
      importShippingRateTable(deps, ACCESS_TOKEN, csv, TODAY),
    ).resolves.toEqual({ status: "imported" });
    const [, args] = rpc.mock.calls[0] as unknown as [
      string,
      { p_rates: unknown[]; p_intra_prefecture_rates: unknown[] },
    ];
    // 中部(7)発、関東(4)あての80サイズと、関東発、中部あての80サイズ。
    expect(args.p_rates).toContainEqual({
      from_region: 7,
      to_region: 4,
      size: 80,
      amount: 7041,
    });
    expect(args.p_rates).toContainEqual({
      from_region: 4,
      to_region: 7,
      size: 80,
      amount: 4071,
    });
    // 同一都道府県内運賃も、発送元の地域とサイズのとおりの組で渡す。
    expect(args.p_intra_prefecture_rates).toContainEqual({
      from_region: 1,
      size: 60,
      amount: 100,
    });
    expect(args.p_intra_prefecture_rates).toContainEqual({
      from_region: 7,
      size: 80,
      amount: 701,
    });
  });

  it("ログインを終えた管理者でないときは、データベースを呼ばない", async () => {
    for (const account of [null, member]) {
      const { deps, rpc } = importDeps("imported", account);
      await expect(
        importShippingRateTable(deps, ACCESS_TOKEN, initialCsv, TODAY),
      ).resolves.toEqual({ status: "not_admin" });
      expect(rpc).not.toHaveBeenCalled();
    }
  });

  it("CSV か確かめた日が決まりに合わないときは、データベースを呼ばない", async () => {
    const { deps, rpc } = importDeps("imported");
    await expect(
      importShippingRateTable(deps, ACCESS_TOKEN, "x", TODAY),
    ).resolves.toMatchObject({ status: "invalid_csv" });
    await expect(
      importShippingRateTable(deps, ACCESS_TOKEN, initialCsv, "2026-12-12"),
    ).resolves.toEqual({ status: "invalid_checked_on" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("データベースの関数が rejected を返したときは not_admin、invalid を返したときは invalid_csv にする", async () => {
    await expect(
      importShippingRateTable(
        importDeps("rejected").deps,
        ACCESS_TOKEN,
        initialCsv,
        TODAY,
      ),
    ).resolves.toEqual({ status: "not_admin" });
    await expect(
      importShippingRateTable(
        importDeps("invalid").deps,
        ACCESS_TOKEN,
        initialCsv,
        TODAY,
      ),
    ).resolves.toMatchObject({ status: "invalid_csv" });
  });

  it("データベースの関数が分からない値を返したときは、誤りにする", async () => {
    await expect(
      importShippingRateTable(
        importDeps("unknown").deps,
        ACCESS_TOKEN,
        initialCsv,
        TODAY,
      ),
    ).rejects.toThrow("分かりません");
  });
});

describe("日本の今日の日付", () => {
  it("日本の時刻で日付を返す(UTC の15時は、日本の翌日の0時)", () => {
    expect(todayInJapan(new Date("2026-12-11T14:59:59Z"))).toBe("2026-12-11");
    expect(todayInJapan(new Date("2026-12-11T15:00:00Z"))).toBe("2026-12-12");
  });
});
