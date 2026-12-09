// 日本の住所と電話番号の入力を扱う、共通の道具。送り先の住所(FR-153)と、生産者の公開の情報(FR-012、FR-028)で使う。

// JIS X 0401 の都道府県の番号の順。番号は、配列の位置に1を足したものである。
export const PREFECTURES = [
  "北海道",
  "青森県",
  "岩手県",
  "宮城県",
  "秋田県",
  "山形県",
  "福島県",
  "茨城県",
  "栃木県",
  "群馬県",
  "埼玉県",
  "千葉県",
  "東京都",
  "神奈川県",
  "新潟県",
  "富山県",
  "石川県",
  "福井県",
  "山梨県",
  "長野県",
  "岐阜県",
  "静岡県",
  "愛知県",
  "三重県",
  "滋賀県",
  "京都府",
  "大阪府",
  "兵庫県",
  "奈良県",
  "和歌山県",
  "鳥取県",
  "島根県",
  "岡山県",
  "広島県",
  "山口県",
  "徳島県",
  "香川県",
  "愛媛県",
  "高知県",
  "福岡県",
  "佐賀県",
  "長崎県",
  "熊本県",
  "大分県",
  "宮崎県",
  "鹿児島県",
  "沖縄県",
] as const;

// 都道府県の番号の文字を確かめる。正しい番号のときは、その数を返し、そうでないときは null を返す。
export function parsePrefectureCode(value: string): number | null {
  const code = Number(value);
  return Number.isInteger(code) && code >= 1 && code <= PREFECTURES.length
    ? code
    : null;
}

// 全角の数字と記号を半角にし(NFKC)、ハイフンの仲間と空白を外す。
export function digitsOnly(value: string): string {
  return value.normalize("NFKC").replace(/[\s\-‐‑‒–—―−ー]/g, "");
}

// 電話番号を、0で始まる国内の形の数字だけに直す。digitsOnly のあと、国番号付きの日本の電話番号
// (+81 と、続く (0) か 0 があれば、それも)を、0 に直す。ブラウザの自動入力やスマートフォンの連絡先から写すと、
// この形で入ることがあるため。
export function domesticPhone(value: string): string {
  const digits = digitsOnly(value);
  const match = /^\+81(?:\(0\)|0)?([0-9]+)$/.exec(digits);
  return match ? `0${match[1]}` : digits;
}

// 0で始まる10桁か11桁の数字か。データベースの決まり(phone の check)と同じにする。
export function isDomesticPhone(value: string): boolean {
  return /^0[0-9]{9,10}$/.test(value);
}

// 住所を、「〒100-0001 東京都千代田区千代田1-1 建物名」の形で示す。郵便番号は数字7桁、都道府県は JIS X 0401 の番号で受け取る。
export function formatAddress(address: {
  postalCode: string;
  prefectureCode: number;
  addressLine: string;
  building: string | null;
}): string {
  const postal = `〒${address.postalCode.slice(0, 3)}-${address.postalCode.slice(3)}`;
  const building = address.building ? ` ${address.building}` : "";
  return `${postal} ${PREFECTURES[address.prefectureCode - 1]}${address.addressLine}${building}`;
}
