import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  parseShippingRateCsv,
  SHIPPING_REGIONS,
  SHIPPING_SIZES,
  type ShippingRateTableContent,
} from "./shipping-rate-csv";
import {
  INTRA_PREFECTURE_ROW_LABEL,
  shippingRateRowsFromOrigin,
} from "./shipping-rate-rows";

// 運賃表のページ(SCR-012。FR-030)で、発送元の地域ごとに示す行を確かめる。最初の運賃の CSV(ヤマト運輸の運賃一覧表の額)を使う。

function initialContent(): ShippingRateTableContent {
  const parsed = parseShippingRateCsv(
    readFileSync("supabase/data/initial-shipping-rates.csv", "utf-8"),
  );
  if (parsed.status !== "valid") {
    throw new Error(parsed.errors.join("\n"));
  }
  return parsed.content;
}

// 額が、発送元、サイズ、送り先の組み合わせごとにすべて違う運賃表。最初の運賃表は、どの組み合わせも「A 発 B あて」と「B 発 A あて」が
// 同じ額で、発送元と送り先を取り違えても額が変わらないため、位置を確かめるときは、この運賃表を使う。
function rateOf(origin: number, size: number, to: number): number {
  return (
    (origin * SHIPPING_SIZES.length + size) * SHIPPING_REGIONS.length + to + 1
  );
}

function intraRateOf(origin: number, size: number): number {
  return 50000 + origin * SHIPPING_SIZES.length + size;
}

function directionalContent(): ShippingRateTableContent {
  return {
    rates: SHIPPING_REGIONS.map((_, origin) =>
      SHIPPING_SIZES.map((_, size) =>
        SHIPPING_REGIONS.map((_, to) => rateOf(origin, size, to)),
      ),
    ),
    intraPrefectureRates: SHIPPING_REGIONS.map((region, origin) =>
      region === "沖縄"
        ? null
        : SHIPPING_SIZES.map((_, size) => intraRateOf(origin, size)),
    ),
    coolFees: [60001, 60002, 60003, 60004],
  };
}

describe("運賃表のページの行", () => {
  it("発送元の地域の行は、その地域から送り先の地域への額を、サイズの順に並べる(発送元と送り先を取り違えない)", () => {
    const chubu = SHIPPING_REGIONS.indexOf("中部");
    const kanto = SHIPPING_REGIONS.indexOf("関東");
    const rows = shippingRateRowsFromOrigin(directionalContent(), chubu);
    expect(rows[0]).toEqual({
      destination: INTRA_PREFECTURE_ROW_LABEL,
      amounts: SHIPPING_SIZES.map((_, size) => intraRateOf(chubu, size)),
    });
    for (const [to, region] of SHIPPING_REGIONS.entries()) {
      expect(rows[to + 1]).toEqual({
        destination: region,
        amounts: SHIPPING_SIZES.map((_, size) => rateOf(chubu, size, to)),
      });
    }
    // 中部発、関東あての80サイズ。関東発、中部あての額とは違う。
    expect(rows[kanto + 1].amounts[1]).toBe(rateOf(chubu, 1, kanto));
    expect(rows[kanto + 1].amounts[1]).not.toBe(rateOf(kanto, 1, chubu));
  });

  it("中部発は、最初に同一都道府県内運賃の行を置き、続いて送り先の12地域の行を、サイズの順の額で並べる(FR-030)", () => {
    const rows = shippingRateRowsFromOrigin(
      initialContent(),
      SHIPPING_REGIONS.indexOf("中部"),
    );
    expect(rows.map((row) => row.destination)).toEqual([
      INTRA_PREFECTURE_ROW_LABEL,
      ...SHIPPING_REGIONS,
    ]);
    for (const row of rows) {
      expect(row.amounts).toHaveLength(SHIPPING_SIZES.length);
    }
    expect(rows[0].amounts.slice(0, 4)).toEqual([790, 1090, 1410, 1730]);
    const kanto = rows.find((row) => row.destination === "関東");
    expect(kanto?.amounts.slice(0, 4)).toEqual([940, 1230, 1530, 2040]);
    const hokkaido = rows.find((row) => row.destination === "北海道");
    expect(hokkaido?.amounts.slice(0, 4)).toEqual([1610, 1900, 2200, 2780]);
  });

  it("同一都道府県内運賃がない沖縄発は、送り先の12地域の行だけを置く", () => {
    const rows = shippingRateRowsFromOrigin(
      initialContent(),
      SHIPPING_REGIONS.indexOf("沖縄"),
    );
    expect(rows.map((row) => row.destination)).toEqual([...SHIPPING_REGIONS]);
    const okinawa = rows.find((row) => row.destination === "沖縄");
    expect(okinawa?.amounts[0]).toBe(940);
  });
});
