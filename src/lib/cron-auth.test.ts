import { describe, expect, it } from "vitest";

import { isAuthorizedCronRequest } from "./cron-auth";

const secret = "s".repeat(32);

describe("isAuthorizedCronRequest", () => {
  it("秘密の値が合う呼び出しを受け付ける", () => {
    expect(isAuthorizedCronRequest(`Bearer ${secret}`, secret)).toBe(true);
  });

  it("秘密の値が違う呼び出しと、Authorization のない呼び出しは、受け付けない", () => {
    expect(isAuthorizedCronRequest(`Bearer ${"x".repeat(32)}`, secret)).toBe(
      false,
    );
    expect(isAuthorizedCronRequest(secret, secret)).toBe(false);
    expect(isAuthorizedCronRequest(null, secret)).toBe(false);
  });

  it("秘密の値が設定されていないときは、どの呼び出しも受け付けない", () => {
    expect(isAuthorizedCronRequest("Bearer ", undefined)).toBe(false);
    expect(isAuthorizedCronRequest("Bearer undefined", undefined)).toBe(false);
    expect(isAuthorizedCronRequest("Bearer ", "")).toBe(false);
  });
});
