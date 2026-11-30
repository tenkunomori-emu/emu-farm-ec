import { describe, expect, it } from "vitest";

import {
  NOTIFICATION_ID_TAG,
  RECIPIENT_REJECTED,
  resendEmailOptions,
  toSendResult,
} from "./mail-sender";

// Resend の口のうち、Resend を呼ばずに確かめられる部分(送る中身と、応答の分け方)を確かめる。

describe("resendEmailOptions", () => {
  it("送る求めに、知らせの id をタグで付ける(IF-107 の知らせで、行を引くため)", () => {
    const options = resendEmailOptions(
      "from@example.com",
      { to: "to@example.com", subject: "件名", text: "本文" },
      "00000000-0000-4000-8000-000000000001",
    );

    expect(options.tags).toEqual([
      {
        name: NOTIFICATION_ID_TAG,
        value: "00000000-0000-4000-8000-000000000001",
      },
    ]);
    expect(options.to).toBe("to@example.com");
  });
});

describe("toSendResult", () => {
  it("誤りがなければ、送れた", () => {
    expect(toSendResult(null)).toEqual({ ok: true });
  });

  it("422 の validation_error は、宛先を受け付けなかったとする(IF-107)", () => {
    expect(
      toSendResult({
        name: "validation_error",
        statusCode: 422,
        message:
          "Invalid `to` field. The email address needs to follow the `email@example.com` or `Name <email@example.com>` format.",
      }),
    ).toEqual({ ok: false, reason: RECIPIENT_REJECTED });
  });

  it("422 の validation_error でも、宛先のほかの欄の誤りは、送り直す(IF-105)", () => {
    expect(
      toSendResult({
        name: "validation_error",
        statusCode: 422,
        message: "Invalid `subject` field.",
      }),
    ).toEqual({ ok: false, reason: "validation_error" });
  });

  it("403 の validation_error(送り元のドメインが確認されていない)は、送り直す", () => {
    expect(
      toSendResult({
        name: "validation_error",
        statusCode: 403,
        message: "The domain is not verified.",
      }),
    ).toEqual({ ok: false, reason: "validation_error" });
  });

  it("429 と 5xx は、送り直す(IF-105)", () => {
    expect(
      toSendResult({
        name: "rate_limit_exceeded",
        statusCode: 429,
        message: "Too many requests.",
      }),
    ).toEqual({ ok: false, reason: "rate_limit_exceeded" });
    expect(
      toSendResult({
        name: "internal_server_error",
        statusCode: 500,
        message: "Internal server error.",
      }),
    ).toEqual({ ok: false, reason: "internal_server_error" });
  });
});
