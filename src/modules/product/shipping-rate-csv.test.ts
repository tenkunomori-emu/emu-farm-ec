import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  decodeShippingRateCsv,
  formatShippingRateCsv,
  parseShippingRateCsv,
  SHIPPING_RATE_CSV_HEADER,
  type ShippingRateTableContent,
} from "./shipping-rate-csv";

// 運賃表の CSV の読み取りと書き出し(SCR-050。FR-029)を確かめる。
// もとにするのは、リポジトリの最初の運賃の CSV(supabase/data/initial-shipping-rates.csv)である。

const initialCsv = readFileSync(
  "supabase/data/initial-shipping-rates.csv",
  "utf-8",
);

function parsed(text: string): ShippingRateTableContent {
  const result = parseShippingRateCsv(text);
  if (result.status !== "valid") {
    throw new Error(result.errors.join("\n"));
  }
  return result.content;
}

function errorsOf(text: string): string[] {
  const result = parseShippingRateCsv(text);
  if (result.status !== "invalid") {
    throw new Error("決まりに合うと読まれました");
  }
  return result.errors;
}

// CSV の行を置き換える。lineNumber は1から数える。
function withLine(text: string, lineNumber: number, line: string): string {
  const lines = text.split(/\r?\n/);
  lines[lineNumber - 1] = line;
  return lines.join("\n");
}

function lineOf(text: string, lineNumber: number): string {
  return text.split(/\r?\n/)[lineNumber - 1];
}

describe("CSV の読み取り", () => {
  it("最初の運賃の CSV を読むと、発送元の地域、サイズ、送り先の地域ごとの運賃になる(FR-029)", () => {
    const content = parsed(initialCsv);
    // 中部(7)発、関東(4)あての60サイズ(1列目)は940円、北海道(1)あての200サイズ(8列目)は8,050円。
    expect(content.rates[6][0][3]).toBe(940);
    expect(content.rates[6][7][0]).toBe(8050);
    expect(content.rates.flat(2)).toHaveLength(12 * 12 * 8);
  });

  it("同一都道府県内運賃は、沖縄発だけを空として読む", () => {
    const content = parsed(initialCsv);
    expect(content.intraPrefectureRates[6]).toEqual([
      790, 1090, 1410, 1730, 2090, 2410, 3030, 3690,
    ]);
    expect(content.intraPrefectureRates[11]).toBeNull();
    expect(
      content.intraPrefectureRates.filter((amounts) => amounts === null),
    ).toHaveLength(1);
  });

  it("クール宅急便の料金を、60、80、100、120サイズの順に読む", () => {
    expect(parsed(initialCsv).coolFees).toEqual([275, 330, 440, 715]);
  });

  it("書き出した CSV を読むと、同じ中身になる", () => {
    const content = parsed(initialCsv);
    expect(parsed(formatShippingRateCsv(content))).toEqual(content);
  });

  it("書き出す CSV は、見出し、96行の運賃、4行のクール宅急便の料金で、行の終わりは CRLF である", () => {
    const csv = formatShippingRateCsv(parsed(initialCsv));
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe(SHIPPING_RATE_CSV_HEADER.join(","));
    expect(lines[1]).toBe(
      "北海道,60,790,940,1190,1320,1460,1460,1610,1610,1920,2070,2070,2340,2340",
    );
    expect(lines[96]).toBe(
      "沖縄,200,,10730,10200,9940,8860,9670,9670,8860,8860,8860,8860,8620,3720",
    );
    expect(lines.slice(97)).toEqual([
      "クール宅急便,60,275",
      "クール宅急便,80,330",
      "クール宅急便,100,440",
      "クール宅急便,120,715",
      "",
    ]);
  });

  it('先頭の BOM、CRLF、行の終わりの空の欄、空の行、3桁ごとの「,」を「"」で囲んだ額を受け付ける(表計算ソフトが保存した CSV)', () => {
    const content = parsed(initialCsv);
    const fromSpreadsheet =
      "﻿" +
      withLine(
        initialCsv,
        2,
        '北海道,60,790,940,"1,190",1320,1460,1460,1610,1610,1920,2070,2070,2340,2340,,',
      )
        .split(/\r?\n/)
        .map((line) => (line.startsWith("クール宅急便") ? `${line},,,,` : line))
        .join("\r\n") +
      ",,,,\r\n\r\n";
    expect(parsed(fromSpreadsheet)).toEqual(content);
  });

  it("行の順は問わない", () => {
    const lines = initialCsv.trimEnd().split(/\r?\n/);
    const [header, ...body] = lines;
    expect(parsed([header, ...body.reverse()].join("\n"))).toEqual(
      parsed(initialCsv),
    );
  });
});

describe("決まりに合わない CSV", () => {
  it("1行目が見出しでないときは、取り込まない", () => {
    expect(errorsOf(withLine(initialCsv, 1, "発送元,サイズ"))[0]).toContain(
      "1行目は、見出し",
    );
    expect(errorsOf("")[0]).toContain("1行目は、見出し");
  });

  it("見出しの列の並びが違うときは、取り込まない(額が別の送り先に入らないため)", () => {
    // 列の数は同じで、北海道と北東北の列を入れ替えた見出し。
    const swapped = [...SHIPPING_RATE_CSV_HEADER];
    [swapped[3], swapped[4]] = [swapped[4], swapped[3]];
    expect(errorsOf(withLine(initialCsv, 1, swapped.join(",")))[0]).toContain(
      "1行目は、見出し",
    );
  });

  it("運賃が欠けた行は、取り込まない(行の番号を示す)", () => {
    const line = lineOf(initialCsv, 50).replace(/,[0-9]+$/, ",");
    expect(errorsOf(withLine(initialCsv, 50, line))).toEqual([
      "50行目: 沖縄あての運賃は、1〜99999の整数(円)で入れてください。",
      "中部発の60サイズの行がありません。",
    ]);
  });

  it("運賃が0円、100,000円以上、小数、数でないときは、取り込まない", () => {
    for (const amount of ["0", "100000", "940.5", "九百四十", "-940", "94 0"]) {
      const line = lineOf(initialCsv, 2).replace(",940,", `,${amount},`);
      expect(errorsOf(withLine(initialCsv, 2, line))[0]).toBe(
        "2行目: 北海道あての運賃は、1〜99999の整数(円)で入れてください。",
      );
    }
  });

  it("99,999円は取り込める", () => {
    const line = lineOf(initialCsv, 2).replace(",940,", ",99999,");
    expect(parsed(withLine(initialCsv, 2, line)).rates[0][0][0]).toBe(99999);
  });

  it("同じ発送元とサイズの行が2つあるときは、取り込まない", () => {
    expect(errorsOf(withLine(initialCsv, 3, lineOf(initialCsv, 2)))).toContain(
      "3行目: 北海道発の60サイズの行が、2つあります。",
    );
  });

  it("発送元の地域やサイズが分からない行は、取り込まない", () => {
    expect(
      errorsOf(
        withLine(
          initialCsv,
          2,
          lineOf(initialCsv, 2).replace("北海道", "東海"),
        ),
      )[0],
    ).toContain("2行目: 1列目は、発送元の地域");
    expect(
      errorsOf(
        withLine(initialCsv, 2, lineOf(initialCsv, 2).replace(",60,", ",70,")),
      )[0],
    ).toBe(
      "2行目: サイズは、60、80、100、120、140、160、180、200 のどれかにしてください。",
    );
  });

  it("欄が多すぎる行は、取り込まない", () => {
    expect(
      errorsOf(withLine(initialCsv, 2, `${lineOf(initialCsv, 2)},100`))[0],
    ).toBe("2行目: 欄が多すぎます。");
  });

  it("同一都道府県内運賃が数でないときは、空として読まず、取り込まない(行の番号を示す)", () => {
    const line = lineOf(initialCsv, 2).replace(",790,", ",abc,");
    expect(errorsOf(withLine(initialCsv, 2, line))).toEqual([
      "2行目: 同一都道府県内運賃は、1〜99999の整数(円)で入れてください。",
      "北海道発の60サイズの行がありません。",
    ]);
  });

  it("発送元の地域の同一都道府県内運賃が、一部のサイズだけ空のときは、取り込まない", () => {
    const line = lineOf(initialCsv, 2).replace(",790,", ",,");
    expect(errorsOf(withLine(initialCsv, 2, line))).toEqual([
      "北海道発の同一都道府県内運賃は、8つのサイズをすべて入れるか、すべて空にしてください。",
    ]);
  });

  it("クール宅急便の料金が欠けた、重なった、サイズが違う、範囲の外のときは、取り込まない", () => {
    const coolLine = 98;
    expect(errorsOf(withLine(initialCsv, coolLine, ""))).toEqual([
      "クール宅急便の60サイズの行がありません。",
    ]);
    expect(
      errorsOf(withLine(initialCsv, coolLine, "クール宅急便,80,330")),
    ).toContain("99行目: クール宅急便の80サイズの行が、2つあります。");
    expect(
      errorsOf(withLine(initialCsv, coolLine, "クール宅急便,140,1000"))[0],
    ).toBe(
      "98行目: クール宅急便のサイズは、60、80、100、120 のどれかにしてください。",
    );
    expect(
      errorsOf(withLine(initialCsv, coolLine, "クール宅急便,60,0"))[0],
    ).toBe(
      "98行目: クール宅急便の料金は、1〜99999の整数(円)で入れてください。",
    );
    expect(
      errorsOf(withLine(initialCsv, coolLine, "クール宅急便,60,275,1"))[0],
    ).toBe(
      "98行目: クール宅急便の行は、「クール宅急便,サイズ,料金」の3つの欄にしてください。",
    );
  });

  it('閉じていない「"」がある行は、取り込まない', () => {
    const line = lineOf(initialCsv, 2).replace(",940,", ',"940,');
    expect(errorsOf(withLine(initialCsv, 2, line))[0]).toBe(
      '2行目: 「"」の閉じ方が正しくありません。',
    );
  });

  it("示す誤りは、10件までにする", () => {
    const lines = initialCsv.trimEnd().split(/\r?\n/);
    const broken = lines.map((line, index) =>
      index === 0 ? line : line.replace(/,[0-9]+$/, ",0"),
    );
    expect(errorsOf(broken.join("\n"))).toHaveLength(10);
  });
});

describe("ファイルの文字コード", () => {
  it("UTF-8 のファイルは、そのまま読む(先頭の BOM は、読み取りで除く)", () => {
    const bytes = new TextEncoder().encode(`﻿${initialCsv}`);
    const text = decodeShippingRateCsv(bytes);
    expect(text).not.toBeNull();
    expect(parsed(text as string)).toEqual(parsed(initialCsv));
  });

  it("Shift_JIS のファイルも読む(表計算ソフトが日本語の CSV を Shift_JIS で保存するため)", () => {
    // 「北海道,60」を Shift_JIS で書いたバイト。
    const bytes = new Uint8Array([
      0x96, 0x6b, 0x8a, 0x43, 0x93, 0xb9, 0x2c, 0x36, 0x30,
    ]);
    expect(decodeShippingRateCsv(bytes)).toBe("北海道,60");
  });

  it("UTF-8 でも Shift_JIS でも読めないときは、null を返す", () => {
    expect(
      decodeShippingRateCsv(new Uint8Array([0x82, 0xff, 0xff])),
    ).toBeNull();
  });
});
