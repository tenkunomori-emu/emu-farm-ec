// 運賃表(ENT-010、ENT-011、ENT-035)の CSV の読み取りと書き出し(SCR-050。FR-029)。
// CSV の形は、ヤマト運輸の宅急便運賃一覧表(全国一覧・現金)と同じ並びにする。管理者が、ヤマト運輸のページと1行ずつ見比べられるためである
// (基本設計書の「生産者、商品、運賃表」の注記)。書き出すときは、次の順に並べる。
//   1行目: 発送元の地域,サイズ,同一都道府県内,北海道,北東北,…,沖縄(見出し)
//   2〜97行目: 発送元の地域とサイズごとに、同一都道府県内運賃と、送り先の12地域への運賃(税込みの円)
//   98〜101行目: クール宅急便,サイズ,料金
// 取り込みでは、見出しのあとの行の順を問わず、表計算ソフトが足す、行の終わりの空の欄と、空の行は読み飛ばす。
// 同一都道府県内運賃は、発送元の地域ごとに、8つのサイズをすべて入れるか、すべて空にする(ENT-011)。
// このファイルは、ほかのファイルを読み込まない(最初の運賃のマイグレーションを確かめるテストからも使うため)。

// ヤマト運輸の運賃一覧表の地域の区分。番号は、この並びの1から12で、データベースに入れる値である。
export const SHIPPING_REGIONS = [
  "北海道",
  "北東北",
  "南東北",
  "関東",
  "信越",
  "北陸",
  "中部",
  "関西",
  "中国",
  "四国",
  "九州",
  "沖縄",
] as const;

// 宅急便のサイズ(FR-024)。
export const SHIPPING_SIZES = [60, 80, 100, 120, 140, 160, 180, 200] as const;

// クール宅急便のサイズ。ヤマト運輸は、120サイズまでしか扱わない(FR-024)。
export const COOL_SIZES = [60, 80, 100, 120] as const;

// 額は、税込みの円で、1円から99,999円の整数(ENT-011、ENT-035)。
export const SHIPPING_AMOUNT_MAX = 99999;

// クール宅急便の料金の行の、1列目の文字。
export const COOL_ROW_LABEL = "クール宅急便";

export const SHIPPING_RATE_CSV_HEADER = [
  "発送元の地域",
  "サイズ",
  "同一都道府県内",
  ...SHIPPING_REGIONS,
] as const;

// 運賃表の中身。
// rates[発送元の地域の番号 - 1][サイズの順][送り先の地域の番号 - 1] が、運賃である。
// intraPrefectureRates[発送元の地域の番号 - 1] は、サイズの順の同一都道府県内運賃で、ない発送元の地域では null である。
// coolFees は、COOL_SIZES の順のクール宅急便の料金である。
export type ShippingRateTableContent = {
  rates: number[][][];
  intraPrefectureRates: (number[] | null)[];
  coolFees: number[];
};

export type ParseShippingRateCsvResult =
  | { status: "valid"; content: ShippingRateTableContent }
  | { status: "invalid"; errors: string[] };

// 画面に示す誤りの数の上限。形が大きく違うファイルで、誤りが何百も並ばないようにする。
const MAX_ERRORS = 10;

// ファイルの中身(バイト)を、文字に直す。UTF-8(先頭の BOM を含む)として読めないときは、Shift_JIS として読む。
// 表計算ソフトは、日本語の CSV を Shift_JIS で保存することがあるためである。どちらでも読めないときは、null を返す。
export function decodeShippingRateCsv(bytes: Uint8Array): string | null {
  for (const encoding of ["utf-8", "shift_jis"]) {
    try {
      // fatal: 読めないバイトがあるときは、置き換えずに誤りにする。
      return new TextDecoder(encoding, { fatal: true }).decode(bytes);
    } catch {
      // 次の文字コードで読む。
    }
  }
  return null;
}

// CSV の文字を読み、運賃表の中身にする。1つでも決まりに合わないときは、誤りを行の番号とともに返す。
export function parseShippingRateCsv(text: string): ParseShippingRateCsvResult {
  const errors: string[] = [];
  const addError = (message: string) => {
    if (errors.length < MAX_ERRORS) {
      errors.push(message);
    }
  };

  const lines = text.replace(/^﻿/, "").split(/\r\n|\n|\r/);
  const rows: { lineNumber: number; cells: string[] }[] = [];
  for (const [index, line] of lines.entries()) {
    const cells = splitCsvLine(line);
    if (cells === null) {
      addError(`${index + 1}行目: 「"」の閉じ方が正しくありません。`);
      continue;
    }
    const trimmed = withoutTrailingEmptyCells(cells.map((cell) => cell.trim()));
    if (trimmed.length > 0) {
      rows.push({ lineNumber: index + 1, cells: trimmed });
    }
  }

  const [header, ...body] = rows;
  if (!header || !sameCells(header.cells, SHIPPING_RATE_CSV_HEADER)) {
    return {
      status: "invalid",
      errors: [
        `1行目は、見出し(${SHIPPING_RATE_CSV_HEADER.join(",")})にしてください。`,
        ...errors,
      ].slice(0, MAX_ERRORS),
    };
  }

  const rates: (number[] | undefined)[][] = SHIPPING_REGIONS.map(() =>
    SHIPPING_SIZES.map(() => undefined),
  );
  const intra: (number | null | undefined)[][] = SHIPPING_REGIONS.map(() =>
    SHIPPING_SIZES.map(() => undefined),
  );
  const coolFees: (number | undefined)[] = COOL_SIZES.map(() => undefined);

  for (const { lineNumber, cells } of body) {
    const [label, sizeText] = cells;
    const at = `${lineNumber}行目`;
    if (label === COOL_ROW_LABEL) {
      const sizeIndex = COOL_SIZES.findIndex(
        (size) => String(size) === sizeText,
      );
      if (sizeIndex < 0) {
        addError(
          `${at}: クール宅急便のサイズは、${COOL_SIZES.join("、")} のどれかにしてください。`,
        );
        continue;
      }
      if (cells.length !== 3) {
        addError(
          `${at}: クール宅急便の行は、「クール宅急便,サイズ,料金」の3つの欄にしてください。`,
        );
        continue;
      }
      if (coolFees[sizeIndex] !== undefined) {
        addError(`${at}: クール宅急便の${sizeText}サイズの行が、2つあります。`);
        continue;
      }
      const fee = parseAmount(cells[2]);
      if (fee === null) {
        addError(`${at}: ${amountRule("クール宅急便の料金")}`);
        continue;
      }
      coolFees[sizeIndex] = fee;
      continue;
    }

    const regionIndex = SHIPPING_REGIONS.findIndex((name) => name === label);
    if (regionIndex < 0) {
      addError(
        `${at}: 1列目は、発送元の地域(${SHIPPING_REGIONS.join("、")})か、「${COOL_ROW_LABEL}」にしてください。`,
      );
      continue;
    }
    const sizeIndex = SHIPPING_SIZES.findIndex(
      (size) => String(size) === sizeText,
    );
    if (sizeIndex < 0) {
      addError(
        `${at}: サイズは、${SHIPPING_SIZES.join("、")} のどれかにしてください。`,
      );
      continue;
    }
    if (cells.length > SHIPPING_RATE_CSV_HEADER.length) {
      addError(`${at}: 欄が多すぎます。`);
      continue;
    }
    if (rates[regionIndex][sizeIndex] !== undefined) {
      addError(`${at}: ${label}発の${sizeText}サイズの行が、2つあります。`);
      continue;
    }
    const intraText = cells[2] ?? "";
    const intraAmount = intraText === "" ? null : parseAmount(intraText);
    if (intraText !== "" && intraAmount === null) {
      addError(`${at}: ${amountRule("同一都道府県内運賃")}`);
      continue;
    }
    const amounts: number[] = [];
    for (const [toIndex, toName] of SHIPPING_REGIONS.entries()) {
      const amount = parseAmount(cells[3 + toIndex] ?? "");
      if (amount === null) {
        addError(`${at}: ${amountRule(`${toName}あての運賃`)}`);
        break;
      }
      amounts.push(amount);
    }
    if (amounts.length !== SHIPPING_REGIONS.length) {
      continue;
    }
    rates[regionIndex][sizeIndex] = amounts;
    intra[regionIndex][sizeIndex] = intraAmount;
  }

  for (const [regionIndex, region] of SHIPPING_REGIONS.entries()) {
    const missing = SHIPPING_SIZES.filter(
      (_, sizeIndex) => rates[regionIndex][sizeIndex] === undefined,
    );
    if (missing.length > 0) {
      addError(`${region}発の${missing.join("、")}サイズの行がありません。`);
      continue;
    }
    const present = intra[regionIndex].filter((amount) => amount !== null);
    if (present.length !== 0 && present.length !== SHIPPING_SIZES.length) {
      addError(
        `${region}発の同一都道府県内運賃は、8つのサイズをすべて入れるか、すべて空にしてください。`,
      );
    }
  }
  const missingCool = COOL_SIZES.filter(
    (_, index) => coolFees[index] === undefined,
  );
  if (missingCool.length > 0) {
    addError(`クール宅急便の${missingCool.join("、")}サイズの行がありません。`);
  }

  if (errors.length > 0) {
    return { status: "invalid", errors };
  }
  return {
    status: "valid",
    content: {
      rates: rates as number[][][],
      intraPrefectureRates: intra.map((amounts) =>
        amounts.every((amount) => amount === null)
          ? null
          : (amounts as number[]),
      ),
      coolFees: coolFees as number[],
    },
  };
}

// 運賃表の中身を、取り込みと同じ形の CSV にする(見出し、発送元の地域とサイズの順の行、クール宅急便の行)。
// 行の終わりは CRLF にする(RFC 4180)。
export function formatShippingRateCsv(
  content: ShippingRateTableContent,
): string {
  const lines = [SHIPPING_RATE_CSV_HEADER.join(",")];
  for (const [regionIndex, region] of SHIPPING_REGIONS.entries()) {
    for (const [sizeIndex, size] of SHIPPING_SIZES.entries()) {
      const intra = content.intraPrefectureRates[regionIndex]?.[sizeIndex];
      lines.push(
        [
          region,
          size,
          intra ?? "",
          ...content.rates[regionIndex][sizeIndex],
        ].join(","),
      );
    }
  }
  for (const [index, size] of COOL_SIZES.entries()) {
    lines.push([COOL_ROW_LABEL, size, content.coolFees[index]].join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}

// 1行を、欄に分ける。「"」で囲んだ欄の中の「,」と、「""」(「"」1つ)を扱う。閉じていない「"」があるときは、null を返す。
function splitCsvLine(line: string): string[] | null {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (char === ",") {
      cells.push(cell);
      cell = "";
    } else {
      cell += char;
    }
  }
  if (quoted) {
    return null;
  }
  cells.push(cell);
  return cells;
}

function withoutTrailingEmptyCells(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") {
    end -= 1;
  }
  return cells.slice(0, end);
}

function sameCells(cells: string[], expected: readonly string[]): boolean {
  return (
    cells.length === expected.length &&
    cells.every((cell, index) => cell === expected[index])
  );
}

// 額の文字を、1〜99,999の整数に直す。3桁ごとの「,」は受け付ける(表計算ソフトが付けることがあるため)。
// 決まりに合わないときは、null を返す。
function parseAmount(value: string): number | null {
  if (!/^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(value)) {
    return null;
  }
  const amount = Number(value.replaceAll(",", ""));
  return amount >= 1 && amount <= SHIPPING_AMOUNT_MAX ? amount : null;
}

function amountRule(name: string): string {
  return `${name}は、1〜${SHIPPING_AMOUNT_MAX}の整数(円)で入れてください。`;
}
