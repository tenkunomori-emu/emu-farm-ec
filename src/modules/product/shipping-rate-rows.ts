import {
  SHIPPING_REGIONS,
  SHIPPING_SIZES,
  type ShippingRateTableContent,
} from "./shipping-rate-csv";

// 運賃表のページ(SCR-012。FR-030)で、発送元の地域ごとに示す表の行。
// 購入者は、自分の送り先の行を探して読むため、行を送り先、列をサイズにする(ヤマト運輸の運賃一覧表の、発送元の地域ごとの表と同じ向き)。
// 同一都道府県内運賃がある発送元の地域では、最初の行に置く。ない発送元の地域(沖縄)では、行を置かない(ENT-011)。

export const INTRA_PREFECTURE_ROW_LABEL = "同一都道府県内";

export type ShippingRateRow = {
  // 送り先。地域の名前か、INTRA_PREFECTURE_ROW_LABEL。
  destination: string;
  // SHIPPING_SIZES の順の額(税込みの円)。
  amounts: number[];
};

// originIndex は、発送元の地域の番号 - 1(SHIPPING_REGIONS の並びの0から11)である。
export function shippingRateRowsFromOrigin(
  content: ShippingRateTableContent,
  originIndex: number,
): ShippingRateRow[] {
  const rows = SHIPPING_REGIONS.map((region, toIndex) => ({
    destination: region,
    amounts: SHIPPING_SIZES.map(
      (_, sizeIndex) => content.rates[originIndex][sizeIndex][toIndex],
    ),
  }));
  const intra = content.intraPrefectureRates[originIndex];
  return intra
    ? [
        { destination: INTRA_PREFECTURE_ROW_LABEL, amounts: [...intra] },
        ...rows,
      ]
    : rows;
}
