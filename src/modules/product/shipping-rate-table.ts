import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, Json } from "@/lib/supabase/database.types";
import type { SignedInAccount } from "@/modules/account";

import {
  COOL_SIZES,
  parseShippingRateCsv,
  SHIPPING_REGIONS,
  SHIPPING_SIZES,
  type ShippingRateTableContent,
} from "./shipping-rate-csv";

// 運賃表(ENT-010、ENT-011、ENT-035)。管理者が CSV で取り込み(SCR-050。FR-029)、だれでも読める(FR-030)。
// 作りの決定は、Issue #341 と議事録_2026_1211 にある。
// 読み取りは、ログインしていない人の立場で、運賃表の全体を1つの値で返すデータベースの関数を呼ぶ(AUTH-040)。
// 運賃は1,152件あり、データの口が1回で返す行の数の上限を超えるため、表の行のままでは読まない。
// 取り込みは、管理者の操作のため、Next.js のアプリが、管理者のログインの状態を確かめてから、管理用の鍵で取り込みの関数を呼ぶ
// (AUTH-041 の (2))。取り込みの関数も、この画面のログインの状態が管理者かを、もう一度確かめる(SYS-018)。

type Db = SupabaseClient<Database>;

export type ShippingRateTableReadDeps = {
  createPublicClient: () => Db;
};

export type ShippingRateTableImportDeps = {
  db: Db;
  getSignedInAccount: (accessToken: string) => Promise<SignedInAccount | null>;
  // 日本の今日の日付(YYYY-MM-DD)。確かめた日が、今日より後でないかを確かめる。
  todayInJapan: () => string;
};

// 運賃表。checkedOn は、いつ確かめた運賃か(YYYY-MM-DD)、importedAt は、取り込んだ日時(ISO 8601)である。
export type ShippingRateTable = {
  checkedOn: string;
  importedAt: string;
  content: ShippingRateTableContent;
};

// 運賃表を読む。データベースが返した値の形が違うときは、誤りにする(誤った運賃で送料を求めないため)。
export async function getShippingRateTable(
  deps: ShippingRateTableReadDeps,
): Promise<ShippingRateTable> {
  const { data, error } = await deps
    .createPublicClient()
    .rpc("product_shipping_rate_table");
  if (error) {
    throw error;
  }
  return toShippingRateTable(data);
}

// 取り込んだ結果。
// imported: 取り込んだ。invalid_csv: CSV が決まりに合わない(errors に、行の番号とともに理由を入れる)。
// invalid_checked_on: 確かめた日が、日付でないか、今日より後。not_admin: この画面が、ログインを終えた管理者でない。
export type ImportShippingRateTableResult =
  | { status: "imported" }
  | { status: "invalid_csv"; errors: string[] }
  | { status: "invalid_checked_on" }
  | { status: "not_admin" };

// CSV の中身を確かめる(取り込む前に、画面に示すため)。取り込みと同じ確かめを行う。
export function checkShippingRateCsv(
  deps: Pick<ShippingRateTableImportDeps, "todayInJapan">,
  csv: string,
  checkedOn: string,
):
  | { status: "valid"; content: ShippingRateTableContent; checkedOn: string }
  | Exclude<
      ImportShippingRateTableResult,
      { status: "imported" | "not_admin" }
    > {
  const parsed = parseShippingRateCsv(csv);
  if (parsed.status === "invalid") {
    return { status: "invalid_csv", errors: parsed.errors };
  }
  const date = checkedOn.trim();
  if (!isDate(date) || date > deps.todayInJapan()) {
    return { status: "invalid_checked_on" };
  }
  return { status: "valid", content: parsed.content, checkedOn: date };
}

// CSV を取り込み、運賃表をまとめて置き換える。CSV と確かめた日は、画面に示したあとに送られた値で、もう一度確かめる。
export async function importShippingRateTable(
  deps: ShippingRateTableImportDeps,
  accessToken: string,
  csv: string,
  checkedOn: string,
): Promise<ImportShippingRateTableResult> {
  // 求めのたびに、この画面が、ログインを終えた管理者かを確かめる(AUTH-030)。
  const account = await deps.getSignedInAccount(accessToken);
  if (account?.accountKind !== "admin") {
    return { status: "not_admin" };
  }
  const checked = checkShippingRateCsv(deps, csv, checkedOn);
  if (checked.status !== "valid") {
    return checked;
  }
  const { content } = checked;
  const { data, error } = await deps.db.rpc(
    "product_import_shipping_rate_table",
    {
      p_session_id: account.sessionId,
      p_auth_user_id: account.authUserId,
      p_checked_on: checked.checkedOn,
      p_rates: SHIPPING_REGIONS.flatMap((_, from) =>
        SHIPPING_SIZES.flatMap((size, sizeIndex) =>
          SHIPPING_REGIONS.map((__, to) => ({
            from_region: from + 1,
            to_region: to + 1,
            size,
            amount: content.rates[from][sizeIndex][to],
          })),
        ),
      ),
      p_intra_prefecture_rates: content.intraPrefectureRates.flatMap(
        (amounts, from) =>
          amounts === null
            ? []
            : SHIPPING_SIZES.map((size, sizeIndex) => ({
                from_region: from + 1,
                size,
                amount: amounts[sizeIndex],
              })),
      ),
      p_cool_fees: COOL_SIZES.map((size, index) => ({
        size,
        amount: content.coolFees[index],
      })),
    },
  );
  if (error) {
    throw error;
  }
  switch (data) {
    case "imported":
      return { status: "imported" };
    case "rejected":
      return { status: "not_admin" };
    // CSV と日付は、上で確かめているため、データベースが断るのは、確かめが食い違ったときだけである。
    // 画面には、取り込めなかったことを示す。
    case "invalid":
      return {
        status: "invalid_csv",
        errors: ["運賃表の決まりに合わないため、取り込めませんでした。"],
      };
    default:
      throw new Error(`運賃表を取り込んだ結果が分かりません: ${data}`);
  }
}

// 日本の今日の日付(YYYY-MM-DD)。
export function todayInJapan(now: Date = new Date()): string {
  // sv-SE の日付の形は、YYYY-MM-DD である。
  return now.toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
}

function isDate(value: string): boolean {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

// データベースの関数が返した値を、運賃表にする。すべての組み合わせがそろっていないときは、誤りにする。
function toShippingRateTable(data: Json): ShippingRateTable {
  if (!isRecord(data)) {
    throw new Error("運賃表がありません");
  }
  const { checked_on, imported_at, rates, intra_prefecture_rates, cool_fees } =
    data;
  if (typeof checked_on !== "string" || typeof imported_at !== "string") {
    throw new Error("運賃表の日付を読めませんでした");
  }

  const rateGrid: (number | undefined)[][][] = SHIPPING_REGIONS.map(() =>
    SHIPPING_SIZES.map(() => SHIPPING_REGIONS.map(() => undefined)),
  );
  for (const [from, to, size, amount] of tuples(rates, 4)) {
    const sizeIndex = sizeIndexOf(SHIPPING_SIZES, size);
    rateGrid[regionIndexOf(from)][sizeIndex][regionIndexOf(to)] = amount;
  }
  const intraGrid: (number | undefined)[][] = SHIPPING_REGIONS.map(() =>
    SHIPPING_SIZES.map(() => undefined),
  );
  for (const [from, size, amount] of tuples(intra_prefecture_rates, 3)) {
    intraGrid[regionIndexOf(from)][sizeIndexOf(SHIPPING_SIZES, size)] = amount;
  }
  const coolFees: (number | undefined)[] = COOL_SIZES.map(() => undefined);
  for (const [size, amount] of tuples(cool_fees, 2)) {
    coolFees[sizeIndexOf(COOL_SIZES, size)] = amount;
  }

  if (
    rateGrid.flat(2).some((amount) => amount === undefined) ||
    coolFees.some((amount) => amount === undefined) ||
    intraGrid.some(
      (amounts) =>
        amounts.some((amount) => amount === undefined) &&
        amounts.some((amount) => amount !== undefined),
    )
  ) {
    throw new Error("運賃表の組み合わせが、そろっていません");
  }
  return {
    checkedOn: checked_on,
    importedAt: imported_at,
    content: {
      rates: rateGrid as number[][][],
      intraPrefectureRates: intraGrid.map((amounts) =>
        amounts.every((amount) => amount === undefined)
          ? null
          : (amounts as number[]),
      ),
      coolFees: coolFees as number[],
    },
  };
}

function isRecord(value: Json): value is { [key: string]: Json | undefined } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// 数の組の並びを読む。形が違うときは、誤りにする。
function tuples(value: Json | undefined, length: number): number[][] {
  if (!Array.isArray(value)) {
    throw new Error("運賃表の形が違います");
  }
  return value.map((item) => {
    if (
      !Array.isArray(item) ||
      item.length !== length ||
      !item.every((n) => typeof n === "number" && Number.isInteger(n))
    ) {
      throw new Error("運賃表の形が違います");
    }
    return item as number[];
  });
}

function regionIndexOf(region: number): number {
  if (
    !Number.isInteger(region) ||
    region < 1 ||
    region > SHIPPING_REGIONS.length
  ) {
    throw new Error(`運賃表の地域が分かりません: ${region}`);
  }
  return region - 1;
}

function sizeIndexOf(sizes: readonly number[], size: number): number {
  const index = sizes.indexOf(size);
  if (index < 0) {
    throw new Error(`運賃表のサイズが分かりません: ${size}`);
  }
  return index;
}
