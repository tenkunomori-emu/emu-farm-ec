import { PREFECTURES } from "@/lib/japanese-address";

import { SHIPPING_REGIONS } from "./shipping-rate-csv";

// 都道府県と、ヤマト運輸の運賃一覧表の地域の対応(ENT-011)。ヤマト運輸の「運賃表(2025年10月1日から運用・現金決済)」と、
// 宅急便運賃一覧表(全国一覧・現金)の見出しの区分のとおりにする。都道府県の番号は、PREFECTURES の並び(JIS X 0401)の1から47である。
// 地域別の商品の送料は、生産者の発送元の都道府県が入る地域と、送り先の都道府県が入る地域から求める(FR-285)。

export type ShippingRegion = (typeof SHIPPING_REGIONS)[number];

const REGION_PREFECTURES: Record<ShippingRegion, readonly string[]> = {
  北海道: ["北海道"],
  北東北: ["青森県", "岩手県", "秋田県"],
  南東北: ["宮城県", "山形県", "福島県"],
  関東: [
    "茨城県",
    "栃木県",
    "群馬県",
    "埼玉県",
    "千葉県",
    "東京都",
    "神奈川県",
    "山梨県",
  ],
  信越: ["新潟県", "長野県"],
  北陸: ["富山県", "石川県", "福井県"],
  中部: ["岐阜県", "静岡県", "愛知県", "三重県"],
  関西: ["滋賀県", "京都府", "大阪府", "兵庫県", "奈良県", "和歌山県"],
  中国: ["鳥取県", "島根県", "岡山県", "広島県", "山口県"],
  四国: ["徳島県", "香川県", "愛媛県", "高知県"],
  九州: [
    "福岡県",
    "佐賀県",
    "長崎県",
    "熊本県",
    "大分県",
    "宮崎県",
    "鹿児島県",
  ],
  沖縄: ["沖縄県"],
};

// 都道府県の番号から、地域の番号(SHIPPING_REGIONS の並びの1から12)を求める。範囲の外の番号では、null を返す。
export function shippingRegionOfPrefecture(
  prefectureCode: number,
): number | null {
  const prefecture = PREFECTURES[prefectureCode - 1];
  if (!Number.isInteger(prefectureCode) || prefecture === undefined) {
    return null;
  }
  const index = SHIPPING_REGIONS.findIndex((region) =>
    REGION_PREFECTURES[region].includes(prefecture),
  );
  return index < 0 ? null : index + 1;
}

// 地域に入る都道府県の名前(送料のページなどで示す)。
export function prefecturesOfShippingRegion(
  region: ShippingRegion,
): readonly string[] {
  return REGION_PREFECTURES[region];
}
