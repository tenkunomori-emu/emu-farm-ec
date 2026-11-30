import { describe, expect, it } from "vitest";

import {
  assertLinkTokenSecret,
  createLinkToken,
  hashLinkToken,
} from "./link-token";

const secret = "a".repeat(32);
const linkId = "0b9f2f5e-6a8c-4d4a-9f5e-2c1d3b4a5e6f";

describe("createLinkToken", () => {
  it("同じ秘密の値と id からは、同じリンクの値になる(送り直しで同じリンクを作れる)", () => {
    expect(createLinkToken(secret, linkId)).toBe(
      createLinkToken(secret, linkId),
    );
  });

  it("id か秘密の値が違えば、違うリンクの値になる", () => {
    const other = "1c0a3a6f-7b9d-4e5b-8a6f-3d2e4c5b6f70";
    expect(createLinkToken(secret, other)).not.toBe(
      createLinkToken(secret, linkId),
    );
    expect(createLinkToken("b".repeat(32), linkId)).not.toBe(
      createLinkToken(secret, linkId),
    );
  });

  it("URL にそのまま入れられる文字だけを使う", () => {
    expect(createLinkToken(secret, linkId)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});

describe("hashLinkToken", () => {
  it("リンクの値から、32バイトの値を求める", () => {
    expect(hashLinkToken(createLinkToken(secret, linkId))).toHaveLength(32);
  });
});

describe("assertLinkTokenSecret", () => {
  it("32文字に満たない秘密の値は、受け付けない", () => {
    expect(() => assertLinkTokenSecret("a".repeat(31))).toThrow();
    expect(() => assertLinkTokenSecret(secret)).not.toThrow();
  });
});
