// 運賃表の管理(SCR-050)のページ。
export const SHIPPING_RATES_ADMIN_PATH = "/admin/shipping-rates";

// 操作のあとに、このページに戻ったときに示す結果(?result=)。
export const SHIPPING_RATES_RESULTS = {
  zone_saved: "地域を保存しました。",
  zone_deleted: "地域を消しました。",
  zone_invalid:
    "地域の名前は1〜30文字、並び順は0〜999の整数で入れてください。保存していません。",
  zone_duplicate: "同じ名前の地域があります。保存していません。",
  zone_in_use:
    "都道府県が入っている地域は、消せません。先に、都道府県をほかの地域に移すか、外してください。",
  zone_not_found: "この地域は、ほかの画面で消されています。",
  prefectures_saved: "都道府県の地域を保存しました。",
  prefectures_invalid:
    "選んだ地域が、ほかの画面で消されています。保存していません。もう一度選んでください。",
  box_size_saved: "箱のサイズを保存しました。",
  box_size_deleted: "箱のサイズを消しました。",
  box_size_invalid:
    "箱のサイズの名前は1〜30文字、並び順は0〜999の整数で入れてください。保存していません。",
  box_size_duplicate: "同じ名前の箱のサイズがあります。保存していません。",
  box_size_in_use:
    "送料が入っている箱のサイズは、消せません。先に、送料をすべて空にして保存してください。",
  box_size_not_found: "この箱のサイズは、ほかの画面で消されています。",
  rates_saved: "送料を保存しました。",
  stale:
    "画面を開いたあとに、ほかの画面で運賃表が変わったため、保存していません。いまの運賃表を表示しています。もう一度入れてください。",
  rates_invalid:
    "送料は、0〜99999の整数(円)で入れてください。送らない組み合わせは、空のままにします。保存していません。",
} as const;

export type ShippingRatesResult = keyof typeof SHIPPING_RATES_RESULTS;

// 結果の種類。保存できなかった結果は、誤りとして示す。
export function isShippingRatesError(result: ShippingRatesResult): boolean {
  return !result.endsWith("_saved") && !result.endsWith("_deleted");
}
