import { afterEach, describe, expect, it, vi } from "vitest";

import { createApplication } from "../../../tests/support/account-fixtures";
import {
  createTestNotificationDeps,
  fakeMailSender,
  findNotification,
} from "../../../tests/support/notification";
import { createTestSupabase } from "../../../tests/support/supabase";

import { recordDeliveryEvent } from "./delivery-events";
import { sendNotification } from "./send";
import { createNotificationStore } from "./store";

// Resend の知らせを受けて、届かなかったことを記録する処理を、ローカルの Supabase に接続して確かめる(IF-107、TST-004)。
// どのテストも、そのテストが作った記録だけを使う(TST-023)。

const db = createTestSupabase();

afterEach(() => {
  vi.restoreAllMocks();
});

function deps(now: Date = new Date()) {
  return { store: createNotificationStore(db), now: () => now };
}

function event(type: string, notificationId: string | null) {
  return {
    type,
    data: notificationId ? { tags: { notification_id: notificationId } } : {},
  };
}

// 送った知らせを1件作る。
async function sentNotification() {
  const application = await createApplication(db);
  const { mailSender } = fakeMailSender();
  await sendNotification(
    createTestNotificationDeps(db, {
      mailSender,
      allowedRecipients: [application.email],
    }),
    application.notificationId,
  );
  return application.notificationId;
}

describe("recordDeliveryEvent", () => {
  it.each(["email.bounced", "email.suppressed", "email.failed"])(
    "%s を受けたら、届かなかった日時を入れる",
    async (type) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const id = await sentNotification();
      const now = new Date();

      expect(await recordDeliveryEvent(deps(now), event(type, id))).toBe(
        "recorded",
      );

      const record = await findNotification(db, id);
      expect(new Date(record.undelivered_at ?? 0)).toEqual(now);
      expect(record.sent_at).not.toBeNull();
    },
  );

  it("届いたことの知らせ(email.delivered)では、何も変えない", async () => {
    const id = await sentNotification();

    expect(
      await recordDeliveryEvent(deps(), event("email.delivered", id)),
    ).toBe("ignored");

    expect((await findNotification(db, id)).undelivered_at).toBeNull();
  });

  it("同じ知らせを2回受けても、最初の日時が残る", async () => {
    const id = await sentNotification();
    const first = new Date(Date.now() - 60 * 1000);

    await recordDeliveryEvent(deps(first), event("email.bounced", id));
    await recordDeliveryEvent(deps(new Date()), event("email.bounced", id));

    expect(
      new Date((await findNotification(db, id)).undelivered_at ?? 0),
    ).toEqual(first);
  });

  it("タグのない知らせと、id の形でないタグの知らせは、記録せず、気づけるように警告を出す", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(
      await recordDeliveryEvent(deps(), event("email.bounced", null)),
    ).toBe("ignored");
    expect(
      await recordDeliveryEvent(deps(), event("email.bounced", "not-a-uuid")),
    ).toBe("ignored");
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("行のない id の知らせは、何も変えない", async () => {
    expect(
      await recordDeliveryEvent(
        deps(),
        event("email.bounced", "00000000-0000-4000-8000-0000000000ff"),
      ),
    ).toBe("not_found");
  });

  it("送らないと決めた知らせには、届かなかった日時を入れない", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const application = await createApplication(db);
    const { mailSender } = fakeMailSender();
    await sendNotification(
      createTestNotificationDeps(db, { mailSender, allowedRecipients: [] }),
      application.notificationId,
    );

    expect(
      await recordDeliveryEvent(
        deps(),
        event("email.bounced", application.notificationId),
      ),
    ).toBe("already_skipped");

    const record = await findNotification(db, application.notificationId);
    expect(record.undelivered_at).toBeNull();
    expect(record.skipped_at).not.toBeNull();
  });
});
