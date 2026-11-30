import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createApplication } from "../../../tests/support/account-fixtures";
import {
  createTestNotificationDeps,
  fakeMailSender,
  findNotification,
} from "../../../tests/support/notification";
import {
  createTestSupabase,
  resetDatabase,
} from "../../../tests/support/supabase";

import { resendUnsentNotifications, sendNotification } from "./send";

// メールの送り直し(OPS-035)を、ローカルの Supabase に接続して確かめる(TST-004)。
// 送り直しは、送る前の知らせをすべて扱う。ほかのテストと同時に動かさず(TST-023)、テストごとに記録を消してから始める。

const db = createTestSupabase();
const minute = 60 * 1000;

// 記録した日時を過去にして、送り直す順(古い順)を決める(TST-025)。
function minutesAgo(minutes: number): Date {
  return new Date(Date.now() - minutes * minute);
}

beforeEach(async () => {
  await resetDatabase();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("resendUnsentNotifications", () => {
  it("送れなかった知らせを、同じ鍵で送り直す(IF-105)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const application = await createApplication(db);
    let down = true;
    const { mailSender, delivered } = fakeMailSender(() =>
      down ? "internal_server_error" : null,
    );
    const deps = createTestNotificationDeps(db, {
      mailSender,
      allowedRecipients: [application.email],
    });

    expect(await sendNotification(deps, application.notificationId)).toBe(
      "failed",
    );
    down = false;
    expect(await resendUnsentNotifications(deps)).toEqual(["sent"]);

    expect(delivered.map((entry) => entry.key)).toEqual([
      application.notificationId,
    ]);
    const record = await findNotification(db, application.notificationId);
    expect(record.sent_at).not.toBeNull();
  });

  it("送った知らせは、送り直さない", async () => {
    const application = await createApplication(db);
    const { mailSender, delivered } = fakeMailSender();
    const deps = createTestNotificationDeps(db, {
      mailSender,
      allowedRecipients: [application.email],
    });

    expect(await resendUnsentNotifications(deps)).toEqual(["sent"]);
    expect(await resendUnsentNotifications(deps)).toEqual([]);

    expect(delivered).toHaveLength(1);
  });

  it("同じ回が同時に2度動いても、メールは1通だけ届く(TST-029)", async () => {
    const application = await createApplication(db);
    const { mailSender, delivered } = fakeMailSender();
    const deps = createTestNotificationDeps(db, {
      mailSender,
      allowedRecipients: [application.email],
    });

    await Promise.all([
      resendUnsentNotifications(deps),
      resendUnsentNotifications(deps),
    ]);

    expect(delivered).toHaveLength(1);
    expect(await resendUnsentNotifications(deps)).toEqual([]);
  });

  it("1件が失敗しても、残りを送る", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const older = await createApplication(db, { createdAt: minutesAgo(2) });
    const newer = await createApplication(db, { createdAt: minutesAgo(1) });
    const { mailSender } = fakeMailSender((key) =>
      key === older.notificationId ? "internal_server_error" : null,
    );
    const deps = createTestNotificationDeps(db, {
      mailSender,
      allowedRecipients: [older.email, newer.email],
    });

    expect(await resendUnsentNotifications(deps)).toEqual(["failed", "sent"]);

    expect(
      (await findNotification(db, older.notificationId)).sent_at,
    ).toBeNull();
    expect(
      (await findNotification(db, newer.notificationId)).sent_at,
    ).not.toBeNull();
  });

  it("1回に扱う件数は、上限までにし、残りは、次の回に送る(OPS-031、TST-030)", async () => {
    const first = await createApplication(db, { createdAt: minutesAgo(3) });
    const second = await createApplication(db, { createdAt: minutesAgo(2) });
    const third = await createApplication(db, { createdAt: minutesAgo(1) });
    const { mailSender, delivered } = fakeMailSender();
    const deps = createTestNotificationDeps(db, {
      mailSender,
      allowedRecipients: [first.email, second.email, third.email],
    });

    expect(await resendUnsentNotifications(deps, 2)).toEqual(["sent", "sent"]);
    expect(delivered.map((entry) => entry.key)).toEqual([
      first.notificationId,
      second.notificationId,
    ]);

    expect(await resendUnsentNotifications(deps, 2)).toEqual(["sent"]);
    expect(delivered.map((entry) => entry.key)).toEqual([
      first.notificationId,
      second.notificationId,
      third.notificationId,
    ]);
  });

  it("送れない知らせが上限の数だけあっても、次の回に、あとの知らせを送る", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    // 送ってよい宛先にない知らせが2件(上限と同じ数)と、送れる知らせが1件。
    await createApplication(db, { createdAt: minutesAgo(3) });
    await createApplication(db, { createdAt: minutesAgo(2) });
    const sendable = await createApplication(db, { createdAt: minutesAgo(1) });
    const { mailSender, delivered } = fakeMailSender();
    const deps = createTestNotificationDeps(db, {
      mailSender,
      allowedRecipients: [sendable.email],
    });

    expect(await resendUnsentNotifications(deps, 2)).toEqual([
      "recipient_not_allowed",
      "recipient_not_allowed",
    ]);
    expect(await resendUnsentNotifications(deps, 2)).toEqual(["sent"]);

    expect(delivered.map((entry) => entry.key)).toEqual([
      sendable.notificationId,
    ]);
  });

  it("届かなかった知らせは、送り直さない(IF-107)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const application = await createApplication(db);
    let rejecting = true;
    const { mailSender, delivered } = fakeMailSender(() =>
      rejecting ? "recipient_rejected" : null,
    );
    const deps = createTestNotificationDeps(db, {
      mailSender,
      allowedRecipients: [application.email],
    });

    expect(await resendUnsentNotifications(deps)).toEqual(["undelivered"]);
    rejecting = false;
    expect(await resendUnsentNotifications(deps)).toEqual([]);

    expect(delivered).toHaveLength(0);
  });

  it("期限を過ぎたリンクのメールは、送り直さない(IF-106)", async () => {
    const createdAt = minutesAgo(120);
    await createApplication(db, {
      createdAt,
      expiresAt: new Date(createdAt.getTime() + 60 * minute),
    });
    const { mailSender, delivered } = fakeMailSender();
    const deps = createTestNotificationDeps(db, {
      mailSender,
      allowedRecipients: [],
    });

    expect(await resendUnsentNotifications(deps)).toEqual([]);
    expect(delivered).toHaveLength(0);
  });
});
