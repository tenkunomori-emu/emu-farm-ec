import { beforeEach, describe, expect, it, vi } from "vitest";

// 入口は、入力を確かめ、モジュールを呼ぶだけである(SYS-050)。モジュールの処理は、モジュールの単体テストで確かめる。
// ここでは、モジュールを置き換え、入口の決まり(どの場合も同じ応答を、処理の前に返す。FR-152)を確かめる。

const mocks = vi.hoisted(() => ({
  afterCallbacks: [] as (() => Promise<void>)[],
  requestPasswordReset: vi.fn(),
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
vi.mock("@/modules/account", async () => {
  const registration = await vi.importActual<
    typeof import("@/modules/account/registration")
  >("@/modules/account/registration");
  return {
    isValidEmail: registration.isValidEmail,
    normalizeEmail: registration.normalizeEmail,
    requestPasswordReset: mocks.requestPasswordReset,
  };
});
vi.mock("@/modules/notification", () => ({
  sendNotification: mocks.sendNotification,
}));

import { submitPasswordResetRequest } from "./actions";
import { initialPasswordResetRequestFormState } from "./state";

function form(email: string): FormData {
  const formData = new FormData();
  formData.set("email", email);
  return formData;
}

async function runAfterCallbacks(): Promise<void> {
  for (const callback of mocks.afterCallbacks) {
    await callback();
  }
}

beforeEach(() => {
  mocks.afterCallbacks.length = 0;
  mocks.requestPasswordReset.mockReset();
  mocks.isHumanRequest.mockReset();
  mocks.isHumanRequest.mockResolvedValue(true);
  mocks.sendNotification.mockReset();
});

describe("submitPasswordResetRequest", () => {
  it("人のブラウザからの送信と確かめられないときは、受け付けない(AUTH-042、AUTH-044)", async () => {
    mocks.isHumanRequest.mockResolvedValue(false);

    const state = await submitPasswordResetRequest(
      initialPasswordResetRequestFormState,
      form("user@example.com"),
    );

    expect(state).toEqual({ status: "rejected", email: "user@example.com" });
    expect(mocks.afterCallbacks).toHaveLength(0);
  });

  it("メールアドレスの形が正しくないときは、受け付けず、入れた値を返す", async () => {
    const state = await submitPasswordResetRequest(
      initialPasswordResetRequestFormState,
      form("not-an-email"),
    );

    expect(state).toEqual({ status: "invalid", email: "not-an-email" });
    expect(mocks.afterCallbacks).toHaveLength(0);
  });

  it("受け付けた応答を、申し込みの処理の前に返し、処理は応答のあとに行う(FR-152)", async () => {
    mocks.requestPasswordReset.mockResolvedValue("notification-id");

    const state = await submitPasswordResetRequest(
      initialPasswordResetRequestFormState,
      form(" User@Example.com "),
    );

    expect(state).toEqual({ status: "accepted" });
    expect(mocks.requestPasswordReset).not.toHaveBeenCalled();

    await runAfterCallbacks();
    expect(mocks.requestPasswordReset).toHaveBeenCalledWith("user@example.com");
    expect(mocks.sendNotification).toHaveBeenCalledWith("notification-id");
  });

  it("登録されていないメールアドレスでも同じ応答を返し、メールは送らない(FR-152)", async () => {
    mocks.requestPasswordReset.mockResolvedValue(null);

    const state = await submitPasswordResetRequest(
      initialPasswordResetRequestFormState,
      form("nobody@example.com"),
    );

    expect(state).toEqual({ status: "accepted" });
    await runAfterCallbacks();
    expect(mocks.sendNotification).not.toHaveBeenCalled();
  });

  it("応答のあとの処理が失敗しても、例外を投げない", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.requestPasswordReset.mockRejectedValue(new Error("失敗"));

    await submitPasswordResetRequest(
      initialPasswordResetRequestFormState,
      form("user@example.com"),
    );

    await expect(runAfterCallbacks()).resolves.toBeUndefined();
  });
});
