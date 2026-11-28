import { afterEach, describe, expect, it, vi } from "vitest";

import type { MailSender } from "./mail-sender";
import {
  resendUnsentNotifications,
  sendNotification,
  type NotificationDeps,
} from "./send";
import type { NotificationRecord, NotificationStore } from "./store";
import type { Mail } from "./templates";

// メールを送るサービスを置き換え、受け取った中身と、送った知らせの記録で確かめる(TST-021)。

const now = new Date("2026-11-29T01:00:00Z");
const confirmUrl = "https://example.com/signup/confirm?token=abc";

function registration(
  id: string,
  sentAt: string | null = null,
): NotificationRecord {
  return {
    id,
    kind: "registration_confirmation",
    recipient_member_id: null,
    recipient_link_id: `link-${id}`,
    sent_at: sentAt,
  };
}

function alreadyRegistered(id: string): NotificationRecord {
  return {
    id,
    kind: "already_registered",
    recipient_member_id: `member-${id}`,
    recipient_link_id: null,
    sent_at: null,
  };
}

// 送った知らせ(ENT-023)の置き換え。markSent は、送った日時がないときだけ入れる。
function fakeStore(records: NotificationRecord[]) {
  const rows = new Map(records.map((record) => [record.id, { ...record }]));
  const store: NotificationStore = {
    async find(id) {
      return rows.get(id) ?? null;
    },
    async listUnsent(limit) {
      return [...rows.values()]
        .filter((row) => row.sent_at === null)
        .slice(0, limit);
    },
    async markSent(id, sentAt) {
      const row = rows.get(id);
      if (row && row.sent_at === null) {
        row.sent_at = sentAt.toISOString();
      }
    },
  };
  return { store, rows };
}

// メールを送るサービスの置き換え。同じ鍵の求めは、Resend と同じく、二度目からは送らない(IF-105)。
function fakeMailSender(fail: (key: string) => string | null = () => null) {
  const delivered: { mail: Mail; key: string }[] = [];
  const mailSender: MailSender = {
    async send(mail, key) {
      const reason = fail(key);
      if (reason) {
        return { ok: false, reason };
      }
      if (!delivered.some((entry) => entry.key === key)) {
        delivered.push({ mail, key });
      }
      return { ok: true };
    },
  };
  return { mailSender, delivered };
}

function deps(
  store: NotificationStore,
  mailSender: MailSender,
  overrides: Partial<NotificationDeps> = {},
): NotificationDeps {
  return {
    store,
    mailSender,
    recipients: {
      async getRegistrationConfirmationRecipient() {
        return { to: "dev@example.com", confirmUrl };
      },
      async getMemberRecipient() {
        return { to: "dev@example.com" };
      },
    },
    recipientPolicy: {
      appEnv: "development",
      allowedRecipients: ["dev@example.com"],
    },
    siteUrl: "https://example.com",
    now: () => now,
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("sendNotification", () => {
  it("登録の確認のメールを、知らせの id を鍵にして送り、送った日時を入れる", async () => {
    const { store, rows } = fakeStore([registration("n1")]);
    const { mailSender, delivered } = fakeMailSender();

    expect(await sendNotification(deps(store, mailSender), "n1")).toBe("sent");

    expect(delivered).toHaveLength(1);
    expect(delivered[0].key).toBe("n1");
    expect(delivered[0].mail.to).toBe("dev@example.com");
    expect(delivered[0].mail.text).toContain(confirmUrl);
    expect(rows.get("n1")?.sent_at).toBe(now.toISOString());
  });

  it("すでに登録されている知らせには、ログインのページへのリンクを入れる", async () => {
    const { store } = fakeStore([alreadyRegistered("n1")]);
    const { mailSender, delivered } = fakeMailSender();

    expect(await sendNotification(deps(store, mailSender), "n1")).toBe("sent");
    expect(delivered[0].mail.text).toContain("https://example.com/login");
  });

  it("送った日時があれば、送らない", async () => {
    const { store } = fakeStore([registration("n1", "2026-11-29T00:00:00Z")]);
    const { mailSender, delivered } = fakeMailSender();

    expect(await sendNotification(deps(store, mailSender), "n1")).toBe(
      "already_sent",
    );
    expect(delivered).toHaveLength(0);
  });

  it("リンクが使えないときは、送らず、送った日時も入れない(IF-106)", async () => {
    const { store, rows } = fakeStore([registration("n1")]);
    const { mailSender, delivered } = fakeMailSender();
    const recipients = {
      getRegistrationConfirmationRecipient: async () => null,
      getMemberRecipient: async () => null,
    };

    expect(
      await sendNotification(deps(store, mailSender, { recipients }), "n1"),
    ).toBe("no_longer_needed");
    expect(delivered).toHaveLength(0);
    expect(rows.get("n1")?.sent_at).toBeNull();
  });

  it("開発と検証の環境では、送ってよい宛先にないときは、送らない(OPS-011)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { store, rows } = fakeStore([registration("n1")]);
    const { mailSender, delivered } = fakeMailSender();
    const recipientPolicy = {
      appEnv: "staging",
      allowedRecipients: ["other@example.com"],
    };

    expect(
      await sendNotification(
        deps(store, mailSender, { recipientPolicy }),
        "n1",
      ),
    ).toBe("recipient_not_allowed");
    expect(delivered).toHaveLength(0);
    expect(rows.get("n1")?.sent_at).toBeNull();
  });

  it("送れなかったときは、送った日時を入れず、例外も投げない", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { store, rows } = fakeStore([registration("n1")]);
    const { mailSender } = fakeMailSender(() => "rate_limit_exceeded");

    expect(await sendNotification(deps(store, mailSender), "n1")).toBe(
      "failed",
    );
    expect(rows.get("n1")?.sent_at).toBeNull();
  });

  it("宛先の読み取りが失敗しても、例外を投げない(もとになった操作を止めない)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { store } = fakeStore([registration("n1")]);
    const { mailSender } = fakeMailSender();
    const recipients = {
      getRegistrationConfirmationRecipient: async () => {
        throw new Error("データベースに届かない");
      },
      getMemberRecipient: async () => null,
    };

    expect(
      await sendNotification(deps(store, mailSender, { recipients }), "n1"),
    ).toBe("failed");
  });
});

describe("resendUnsentNotifications", () => {
  it("送れなかった知らせを、同じ鍵で送り直す", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { store, rows } = fakeStore([registration("n1")]);
    let down = true;
    const { mailSender, delivered } = fakeMailSender(() =>
      down ? "internal_server_error" : null,
    );

    await sendNotification(deps(store, mailSender), "n1");
    down = false;
    expect(await resendUnsentNotifications(deps(store, mailSender))).toEqual([
      "sent",
    ]);

    expect(delivered.map((entry) => entry.key)).toEqual(["n1"]);
    expect(rows.get("n1")?.sent_at).toBe(now.toISOString());
  });

  it("同じ回が2度動いても、メールは1通だけ届く(TST-029)", async () => {
    const { store } = fakeStore([registration("n1")]);
    const { mailSender, delivered } = fakeMailSender();

    await Promise.all([
      resendUnsentNotifications(deps(store, mailSender)),
      resendUnsentNotifications(deps(store, mailSender)),
    ]);

    expect(delivered).toHaveLength(1);
  });

  it("1件が失敗しても、残りを送る", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { store, rows } = fakeStore([registration("n1"), registration("n2")]);
    const { mailSender } = fakeMailSender((key) =>
      key === "n1" ? "internal_server_error" : null,
    );

    expect(await resendUnsentNotifications(deps(store, mailSender))).toEqual([
      "failed",
      "sent",
    ]);
    expect(rows.get("n2")?.sent_at).toBe(now.toISOString());
  });

  it("1回に扱う件数は、上限までにする(OPS-031)", async () => {
    const { store } = fakeStore([
      registration("n1"),
      registration("n2"),
      registration("n3"),
    ]);
    const { mailSender, delivered } = fakeMailSender();

    expect(
      await resendUnsentNotifications(deps(store, mailSender), 2),
    ).toHaveLength(2);
    expect(delivered.map((entry) => entry.key)).toEqual(["n1", "n2"]);
  });
});
