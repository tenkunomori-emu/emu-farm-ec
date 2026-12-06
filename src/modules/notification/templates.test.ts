import { describe, expect, it } from "vitest";

import { producerStripeRequirementsMail } from "./templates";

// Stripe の求めと、受け付けが止まった知らせ(IF-083)の文面。中身は、知らせを記録したときの状態である(IF-105)。
describe("producerStripeRequirementsMail", () => {
  const producerUrl = "https://example.com/producer";

  it("作った直後のアカウント(求めがあり、期限がなく、支払いの受け付けも入金も有効でない)では、提出を求め、注文できないことと、入金が有効でないことを書き、期限は書かない", () => {
    const mail = producerStripeRequirementsMail(
      "p@example.com",
      {
        paymentsEnabled: false,
        requirementsDue: true,
        deadline: null,
        payoutsEnabled: false,
      },
      producerUrl,
    );

    expect(mail.to).toBe("p@example.com");
    expect(mail.subject).toContain("情報の提出を求めています");
    expect(mail.text).toContain("注文できません");
    expect(mail.text).toContain("入金を有効にしていません");
    expect(mail.text).not.toContain("期限");
    // リンクは、生産者の画面の入口を指す(ログインのページではない)。
    expect(mail.text).toContain(producerUrl);
  });

  it("期限があるときは、日本時間で期限を書く(FR-260)", () => {
    const mail = producerStripeRequirementsMail(
      "p@example.com",
      {
        paymentsEnabled: true,
        requirementsDue: true,
        deadline: "2027-01-19T15:00:00.000Z",
        payoutsEnabled: true,
      },
      producerUrl,
    );

    expect(mail.text).toContain("2027年1月20日 0:00(日本時間)");
    expect(mail.text).not.toContain("注文できません");
  });

  it("求めがなく、入金だけが止まったときは、入金が止まったことを件名と本文に書く", () => {
    const mail = producerStripeRequirementsMail(
      "p@example.com",
      {
        paymentsEnabled: true,
        requirementsDue: false,
        deadline: null,
        payoutsEnabled: false,
      },
      producerUrl,
    );

    expect(mail.subject).toContain("止まっています");
    expect(mail.text).toContain("入金を有効にしていません");
    expect(mail.text).not.toContain("提出を求めています");
  });
});
