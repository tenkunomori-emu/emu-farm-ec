import { describe, expect, it } from "vitest";

import { characterLength } from "./text-length";

describe("characterLength", () => {
  it("サロゲートペアの文字を、1文字と数える(PostgreSQL の char_length と同じ)", () => {
    expect(characterLength("𠮷野家")).toBe(3);
    expect("𠮷野家".length).toBe(4);
  });

  it("ふつうの文字と空の文字列を数える", () => {
    expect(characterLength("天空の森")).toBe(4);
    expect(characterLength("")).toBe(0);
  });
});
