import { describe, expect, it } from "vitest";

import { isAllowedRecipient, parseAllowedRecipients } from "./recipient-policy";

describe("parseAllowedRecipients", () => {
  it("コンマで分け、空白を除き、小文字にそろえる", () => {
    expect(
      parseAllowedRecipients(" Dev@Example.com, ,qa@example.com "),
    ).toEqual(["dev@example.com", "qa@example.com"]);
  });

  it("値がないときは、空の一覧にする", () => {
    expect(parseAllowedRecipients(undefined)).toEqual([]);
  });
});

describe("isAllowedRecipient", () => {
  const allowedRecipients = ["dev@example.com"];

  it("本番の環境では、どの宛先にも送る", () => {
    expect(
      isAllowedRecipient(
        { appEnv: "production", allowedRecipients: [] },
        "a@example.com",
      ),
    ).toBe(true);
  });

  it.each(["development", "staging"])(
    "%s の環境では、送ってよい宛先にだけ送る",
    (appEnv) => {
      expect(
        isAllowedRecipient({ appEnv, allowedRecipients }, "DEV@example.com"),
      ).toBe(true);
      expect(
        isAllowedRecipient({ appEnv, allowedRecipients }, "other@example.com"),
      ).toBe(false);
    },
  );

  it("APP_ENV がないときは、本番として扱わない", () => {
    expect(
      isAllowedRecipient(
        { appEnv: undefined, allowedRecipients },
        "other@example.com",
      ),
    ).toBe(false);
  });
});
