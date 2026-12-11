import type { ShippingRateTableContent } from "@/modules/product";

// 運賃表の取り込み(SCR-050)のページ。
export const SHIPPING_RATES_ADMIN_PATH = "/admin/shipping-rates";

// 今の運賃表を CSV で書き出す入口。
export const SHIPPING_RATES_DOWNLOAD_PATH = "/admin/shipping-rates/download";

// 取り込むファイルの大きさの上限(バイト)。運賃表の CSV は、およそ6KB である。
export const SHIPPING_RATES_FILE_MAX_BYTES = 100_000;

// 取り込む前に中身を示すフォームの状態。
//   idle: まだ送っていない。
//   preview: CSV が決まりに合った。中身を示し、取り込むかを確かめる。csv は、取り込むときに送り直す。
//   invalid_csv: CSV が決まりに合わない(errors に理由)。
//   invalid_file: ファイルが選ばれていない、大きすぎる、文字コードを読めない。
//   invalid_checked_on: 確かめた日が、日付でないか、今日より後。
// checkedOn は、入れられた確かめた日である。誤りを返したときも、入れた値を入力欄に戻すために返す。
export type ShippingRatesPreviewState =
  | { status: "idle" }
  | {
      status: "preview";
      checkedOn: string;
      csv: string;
      content: ShippingRateTableContent;
    }
  | { status: "invalid_csv"; checkedOn: string; errors: string[] }
  | { status: "invalid_file" | "invalid_checked_on"; checkedOn: string };

export const initialShippingRatesPreviewState: ShippingRatesPreviewState = {
  status: "idle",
};

export const SHIPPING_RATES_PREVIEW_MESSAGES = {
  invalid_file: `CSV のファイル(${SHIPPING_RATES_FILE_MAX_BYTES / 1000}KB まで。文字コードは UTF-8 か Shift_JIS)を選んでください。`,
  invalid_checked_on: "いつ確かめた運賃かを、今日までの日付で入れてください。",
} as const;

// 取り込んだあとに、このページに戻ったときに示す結果(?result=)。
export const SHIPPING_RATES_RESULTS = {
  imported: "運賃表を取り込みました。",
  invalid:
    "取り込めませんでした。運賃表は変わっていません。もう一度、ファイルを選んでください。",
} as const;

export type ShippingRatesResult = keyof typeof SHIPPING_RATES_RESULTS;
