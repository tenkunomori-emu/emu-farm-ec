// アプリケーション手数料の率(FR-015)の入力を、数に直す。
// 受け付けるのは、0以上100未満、小数2桁までの値である(生産者の表の率と、率を変える関数と同じ範囲)。
// 全角の数字と小数点も受け付けるため、NFKC で半角にそろえ、前後の空白を除いてから確かめる。
// 先頭の0を続けた値(05 など)と、指数の形(1e1 など)は受け付けない。受け付けないときは null を返す。
const FEE_PERCENT_PATTERN = /^(0|[1-9][0-9]?)(\.[0-9]{1,2})?$/;

export function parseFeePercent(input: string): number | null {
  const text = input.normalize("NFKC").trim();
  if (!FEE_PERCENT_PATTERN.test(text)) {
    return null;
  }
  return Number(text);
}
