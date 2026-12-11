import { readFileSync } from "node:fs";

import { expect, it } from "vitest";

import {
  COOL_SIZES,
  parseShippingRateCsv,
  SHIPPING_REGIONS,
  SHIPPING_SIZES,
} from "./shipping-rate-csv";

// 最初の運賃表のマイグレーション(supabase/migrations/20261211120000_shipping_rate_table.sql)の行が、
// リポジトリの CSV(supabase/data/initial-shipping-rates.csv)を、取り込みと同じ読み取りで読んだ中身と同じであることを確かめる。
// 額を手で写さず、CSV から作ったことを確かめ、写し間違いを防ぐためである(Issue #341)。

const migration = readFileSync(
  "supabase/migrations/20261211120000_shipping_rate_table.sql",
  "utf-8",
);

function insertSql(table: string, columns: string[], rows: number[][]): string {
  return `insert into public.${table} (${columns.join(", ")}) values\n${rows
    .map((row) => `  (${row.join(", ")})`)
    .join(",\n")};\n`;
}

it("最初の運賃表のマイグレーションの行は、リポジトリの CSV と同じである", () => {
  const parsed = parseShippingRateCsv(
    readFileSync("supabase/data/initial-shipping-rates.csv", "utf-8"),
  );
  if (parsed.status !== "valid") {
    throw new Error(parsed.errors.join("\n"));
  }
  const { rates, intraPrefectureRates, coolFees } = parsed.content;

  const expected =
    insertSql(
      "shipping_rates",
      ["from_region", "to_region", "size", "amount"],
      SHIPPING_REGIONS.flatMap((_, from) =>
        SHIPPING_SIZES.flatMap((size, sizeIndex) =>
          SHIPPING_REGIONS.map((__, to) => [
            from + 1,
            to + 1,
            size,
            rates[from][sizeIndex][to],
          ]),
        ),
      ),
    ) +
    "\n" +
    insertSql(
      "shipping_intra_prefecture_rates",
      ["from_region", "size", "amount"],
      intraPrefectureRates.flatMap((amounts, from) =>
        amounts === null
          ? []
          : SHIPPING_SIZES.map((size, sizeIndex) => [
              from + 1,
              size,
              amounts[sizeIndex],
            ]),
      ),
    ) +
    "\n" +
    insertSql(
      "shipping_cool_fees",
      ["size", "amount"],
      COOL_SIZES.map((size, index) => [size, coolFees[index]]),
    );

  // マイグレーションの最後が、CSV から作った行である。
  expect(migration.endsWith(expected)).toBe(true);
});
