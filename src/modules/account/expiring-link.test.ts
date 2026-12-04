import { describe, expect, it } from "vitest";

import { expiringLinkUrl, issueExpiringLink } from "./expiring-link";
import { createLinkToken, hashLinkToken } from "./link-token";

const secret = "a".repeat(32);
const linkId = "0b9f2f5e-6a8c-4d4a-9f5e-2c1d3b4a5e6f";

describe("issueExpiringLink", () => {
  it("リンクの id と、リンクの値から求めた値と、1時間後の期限を返す(AUTH-015、AUTH-016)", () => {
    const now = new Date("2026-12-04T03:00:00.000Z");
    const link = issueExpiringLink({
      linkTokenSecret: secret,
      now: () => now,
      newId: () => linkId,
    });
    expect(link).toEqual({
      linkId,
      tokenHash: `\\x${hashLinkToken(createLinkToken(secret, linkId)).toString("hex")}`,
      expiresAt: "2026-12-04T04:00:00.000Z",
    });
  });
});

describe("expiringLinkUrl", () => {
  it("指したページに、リンクの id から作ったリンクの値を付ける(同じ id からは同じ URL。IF-105)", () => {
    const url = expiringLinkUrl(
      { linkTokenSecret: secret, siteUrl: "https://example.com" },
      "/producer-invitation",
      linkId,
    );
    expect(url).toBe(
      `https://example.com/producer-invitation?token=${createLinkToken(secret, linkId)}`,
    );
  });
});
