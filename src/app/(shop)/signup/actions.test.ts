import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 入口は、入力を確かめ、モジュールを呼ぶだけである(SYS-050)。モジュールの処理は、モジュールの単体テストで確かめる。
// ここでは、モジュールを置き換え、入口の決まり(どの場合も同じ応答を、処理の前に返す。FR-142)を確かめる。

const mocks = vi.hoisted(() => ({
  afterCallbacks: [] as (() => Promise<void>)[],
  applyForRegistration: vi.fn(),
  isHumanRequest: vi.fn(),
  sendNotification: vi.fn(),
}));

vi.mock("next/server", () => ({
  after: (callback: () => Promise<void>) => {
    mocks.afterCallbacks.push(callback);
  },
}));
vi.mock("@/lib/bot-check", () => ({
  isHumanRequest: mocks.isHumanRequest,
}));
vi.mock("@/modules/account", async () => ({
  validateRegistrationApplication: (
    await vi.importActual<typeof import("@/modules/account/registration")>(
      "@/modules/account/registration",
    )
  ).validateRegistrationApplication,
  applyForRegistration: mocks.applyForRegistration,
}));
vi.mock("@/modules/notification", () => ({
  sendNotification: mocks.sendNotification,
}));

import { submitRegistrationApplication } from "./actions";
import { initialSignupFormState } from "./state";

function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    formData.set(name, value);
  }
  return formData;
}

const validFields = {
  email: " User@Example.com ",
  password: "correct-horse-battery",
  agreedToTerms: "on",
};

async function runAfterCallbacks(): Promise<void> {
  for (const callback of mocks.afterCallbacks) {
    await callback();
  }
}

beforeEach(() => {
  mocks.afterCallbacks.length = 0;
  mocks.applyForRegistration.mockReset();
  mocks.isHumanRequest.mockReset();
  mocks.isHumanRequest.mockResolvedValue(true);
  mocks.sendNotification.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("submitRegistrationApplication", () => {
  it("人のブラウザからの送信と確かめられないときは、入力が正しくても、受け付けず、申し込みを処理しない(AUTH-042、AUTH-044)", async () => {
    mocks.isHumanRequest.mockResolvedValue(false);

    const state = await submitRegistrationApplication(
      initialSignupFormState,
      form(validFields),
    );
    await runAfterCallbacks();

    expect(state).toEqual({
      status: "rejected",
      input: { email: " User@Example.com ", agreedToTerms: true },
    });
    expect(mocks.afterCallbacks).toHaveLength(0);
    expect(mocks.applyForRegistration).not.toHaveBeenCalled();
  });

  it("入力に誤りがあれば、誤りを返し、申し込みを処理しない", async () => {
    const state = await submitRegistrationApplication(
      initialSignupFormState,
      form({ email: "user", password: "short" }),
    );

    expect(state).toEqual({
      status: "invalid",
      errors: ["email_invalid", "password_too_short", "terms_not_agreed"],
      input: { email: "user", agreedToTerms: false },
    });
    expect(mocks.afterCallbacks).toHaveLength(0);
  });

  it("受け付けた応答を返してから、申し込みを処理し、メールを送る(FR-142)", async () => {
    mocks.applyForRegistration.mockResolvedValue("notification-1");

    const state = await submitRegistrationApplication(
      initialSignupFormState,
      form(validFields),
    );

    // 応答を返した時点では、まだ処理していない。
    expect(state).toEqual({ status: "accepted" });
    expect(mocks.applyForRegistration).not.toHaveBeenCalled();

    await runAfterCallbacks();
    expect(mocks.applyForRegistration).toHaveBeenCalledWith({
      email: "user@example.com",
      password: "correct-horse-battery",
    });
    expect(mocks.sendNotification).toHaveBeenCalledWith("notification-1");
  });

  it("送る知らせがないときは、メールを送らない", async () => {
    mocks.applyForRegistration.mockResolvedValue(null);

    await submitRegistrationApplication(
      initialSignupFormState,
      form(validFields),
    );
    await runAfterCallbacks();

    expect(mocks.sendNotification).not.toHaveBeenCalled();
  });

  it("処理が失敗しても、応答は同じで、例外を外に出さず、ログにパスワードを出さない(AUTH-020)", async () => {
    const logged: unknown[] = [];
    vi.spyOn(console, "error").mockImplementation((...args) => {
      logged.push(...args);
    });
    mocks.applyForRegistration.mockRejectedValue(
      new Error("データベースに接続できない"),
    );

    const state = await submitRegistrationApplication(
      initialSignupFormState,
      form(validFields),
    );
    await expect(runAfterCallbacks()).resolves.toBeUndefined();

    expect(state).toEqual({ status: "accepted" });
    expect(logged).toHaveLength(2);
    expect(JSON.stringify(logged.map(String))).not.toContain(
      validFields.password,
    );
  });
});
