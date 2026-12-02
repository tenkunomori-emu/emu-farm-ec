import { describe, expect, it } from "vitest";
import {
  authenticatorNameOf,
  registrationLabel,
  secondFactorNames,
} from "./second-factor-name";

// 2026-12-02 15:59:37(日本時間)
const now = new Date("2026-12-02T06:59:37Z");

describe("registrationLabel", () => {
  it("日本時間の日時を、ハイフンでつないだ形にする", () => {
    expect(registrationLabel(now)).toBe("2026-12-02 15-59-37");
  });

  it("日本時間の0時台は、00 にする", () => {
    expect(registrationLabel(new Date("2026-12-01T15:05:09Z"))).toBe(
      "2026-12-02 00-05-09",
    );
  });
});

describe("secondFactorNames", () => {
  it("手段の名前と発行者の名前に、同じ日時を入れる。コロンとスラッシュは入らない(FR-226、FR-247、SCR-004)", () => {
    const names = secondFactorNames(now, new Set());
    expect(names).toEqual({
      friendlyName: "認証アプリ 2026-12-02 15-59-37",
      issuer: "天空の森エミュー牧場 2026-12-02 15-59-37",
    });
    expect(names.issuer).not.toMatch(/[:/]/);
    expect(names.friendlyName).not.toMatch(/[:/]/);
  });

  it("今の手段の名前と重なるときは、手段の名前と発行者の名前に同じ番号を付ける(FR-226、SCR-004)", () => {
    const names = secondFactorNames(
      now,
      new Set([
        "認証アプリ 2026-12-02 15-59-37",
        "認証アプリ 2026-12-02 15-59-37 (2)",
      ]),
    );
    expect(names).toEqual({
      friendlyName: "認証アプリ 2026-12-02 15-59-37 (3)",
      issuer: "天空の森エミュー牧場 2026-12-02 15-59-37 (3)",
    });
  });
});

describe("authenticatorNameOf", () => {
  it("手段の名前から、認証アプリの行に出る発行者の名前を求める。番号も同じにする(FR-226、FR-247、SCR-004)", () => {
    for (const used of [
      new Set<string>(),
      new Set(["認証アプリ 2026-12-02 15-59-37"]),
    ]) {
      const names = secondFactorNames(now, used);
      expect(authenticatorNameOf(names.friendlyName)).toBe(names.issuer);
    }
  });

  it("発行者の名前に日時を入れる前に登録した手段と、名前のない手段は、null にする", () => {
    expect(authenticatorNameOf("認証アプリ 2026/12/02 15:59:37")).toBeNull();
    expect(
      authenticatorNameOf("認証アプリ 2026/12/02 15:59:37 (2)"),
    ).toBeNull();
    expect(authenticatorNameOf("認証アプリ")).toBeNull();
    expect(authenticatorNameOf(null)).toBeNull();
  });
});
