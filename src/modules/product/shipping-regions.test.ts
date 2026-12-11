import { describe, expect, it } from "vitest";

import { PREFECTURES } from "@/lib/japanese-address";

import { SHIPPING_REGIONS } from "./shipping-rate-csv";
import {
  prefecturesOfShippingRegion,
  shippingRegionOfPrefecture,
} from "./shipping-regions";

// 都道府県と、ヤマト運輸の運賃一覧表の地域の対応(ENT-011。FR-285)を確かめる。
// 対応は、ヤマト運輸の「運賃表(2025年10月1日から運用・現金決済)」の地域の区分と照らした。

function codeOf(prefecture: string): number {
  return PREFECTURES.indexOf(prefecture as (typeof PREFECTURES)[number]) + 1;
}

describe("都道府県と地域の対応", () => {
  it("47都道府県が、どれも1つの地域に入る", () => {
    const counts = new Map<number, number>();
    for (const [index, prefecture] of PREFECTURES.entries()) {
      const region = shippingRegionOfPrefecture(index + 1);
      expect(region, prefecture).not.toBeNull();
      counts.set(region as number, (counts.get(region as number) ?? 0) + 1);
    }
    expect([...counts.values()].reduce((a, b) => a + b, 0)).toBe(47);
    const listed = SHIPPING_REGIONS.flatMap((region) =>
      prefecturesOfShippingRegion(region),
    );
    expect(new Set(listed).size).toBe(47);
    expect([...listed].sort()).toEqual([...PREFECTURES].sort());
  });

  it("静岡県、愛知県、三重県、岐阜県は、中部(7)に入る", () => {
    for (const prefecture of ["静岡県", "愛知県", "三重県", "岐阜県"]) {
      expect(shippingRegionOfPrefecture(codeOf(prefecture))).toBe(7);
    }
  });

  it("地域ごとの都道府県の数は、ヤマト運輸の区分と同じである", () => {
    expect(
      SHIPPING_REGIONS.map(
        (region) => prefecturesOfShippingRegion(region).length,
      ),
    ).toEqual([1, 3, 3, 8, 2, 3, 4, 6, 5, 4, 7, 1]);
  });

  it("山梨県は関東、新潟県は信越、沖縄県は沖縄(12)に入る", () => {
    expect(shippingRegionOfPrefecture(codeOf("山梨県"))).toBe(4);
    expect(shippingRegionOfPrefecture(codeOf("新潟県"))).toBe(5);
    expect(shippingRegionOfPrefecture(codeOf("沖縄県"))).toBe(12);
  });

  it("範囲の外の番号では、null を返す", () => {
    expect(shippingRegionOfPrefecture(0)).toBeNull();
    expect(shippingRegionOfPrefecture(48)).toBeNull();
    expect(shippingRegionOfPrefecture(1.5)).toBeNull();
  });
});
