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

describe("運賃表のページの行", () => {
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
