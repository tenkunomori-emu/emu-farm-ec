import { describe, expect, it } from "vitest";

import { parseFeePercent } from "./fee-percent";

// アプリケーション手数料の率の入力(FR-015)を、数に直す処理を確かめる。データベースには接続しない。

describe("parseFeePercent", () => {
  it.each([
    ["0", 0],
    ["8", 8],
    ["15", 15],
    ["12.5", 12.5],
    ["99.99", 99.99],
    ["0.01", 0.01],
    [" 15 ", 15],
    ["1５.５", 15.5],
  ])("0以上100未満、小数2桁までの値を受け付ける(%s)", (input, expected) => {
    expect(parseFeePercent(input)).toBe(expected);
  });

  it.each([
    [""],
    ["100"],
    ["-1"],
    ["12.345"],
    ["05"],
    ["1e1"],
    ["15%"],
    ["12."],
    [".5"],
    ["abc"],
  ])("範囲の外と、形の違う値は受け付けない(%s)", (input) => {
    expect(parseFeePercent(input)).toBeNull();
  });
});
