import { beforeEach, describe, expect, it, vi } from "vitest";

// 入口は、入力を確かめ、モジュールを呼ぶだけである(SYS-050)。手段の追加と削除の処理は、モジュールの結合テスト
// (tests/integration/second-factor-methods.test.ts)で確かめる。ここでは、モジュールと Next.js の Cookie を置き換え、
// 手段の画面(SCR-028)の、ログインを終えた人の入口の決まりを確かめる。
// コードが合うと、前のリフレッシュトークンは使えなくなるため、結果に tokens があれば、失敗の結果でも Cookie に書く(議事録_2026_1202)。

const mocks = vi.hoisted(() => ({
  isHumanRequest: vi.fn(),
  reauthenticateForAddition: vi.fn(),
  startAddition: vi.fn(),
  finishAddition: vi.fn(),
  removeSecondFactor: vi.fn(),
  sendNotification: vi.fn(),
  cookies: new Map<string, { value: string; options: unknown }>(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({
  // 応答のあとに行う処理は、すぐに行う。
  after: (task: () => Promise<void>) => {
    void task();
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const cookie = mocks.cookies.get(name);
      return cookie ? { name, value: cookie.value } : undefined;
    },
    set: (name: string, value: string, options: unknown) => {
      mocks.cookies.set(name, { value, options });
    },
    delete: (cookie: { name: string }) => {
      mocks.cookies.delete(cookie.name);
    },
  }),
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/lib/bot-check", () => ({
  isHumanRequest: mocks.isHumanRequest,
}));
vi.mock("@/modules/notification", () => ({
  sendNotification: mocks.sendNotification,
}));
vi.mock("@/modules/account", async () => {
  const cookie = await vi.importActual<
    typeof import("@/modules/account/login-cookie")
  >("@/modules/account/login-cookie");
  const throttle = await vi.importActual<
    typeof import("@/modules/account/login-throttle")
  >("@/modules/account/login-throttle");
  return {
    ...cookie,
    RESET_MARKER_COOKIE: throttle.RESET_MARKER_COOKIE,
    currentLoginCookieOptions: () =>
      cookie.loginCookieOptions({ appEnv: "production", onVercel: true }),
    reauthenticateForAddition: mocks.reauthenticateForAddition,
    startAddition: mocks.startAddition,
    finishAddition: mocks.finishAddition,
    removeSecondFactor: mocks.removeSecondFactor,
  };
});

import {
  submitAdditionFinish,
  submitAdditionStart,
  submitReauthentication,
  submitRemoval,
} from "./actions";
import {
  initialAdditionFinishFormState,
  initialReauthenticationFormState,
  initialRemovalFormState,
} from "./state";

function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    formData.set(name, value);
  }
  return formData;
}

const newTokens = { accessToken: "new-access", refreshToken: "new-refresh" };

function cookieValues() {
  return {
    accessToken: mocks.cookies.get("login_access_token")?.value,
    refreshToken: mocks.cookies.get("login_refresh_token")?.value,
  };
}

beforeEach(() => {
  mocks.isHumanRequest.mockReset();
  mocks.isHumanRequest.mockResolvedValue(true);
  mocks.reauthenticateForAddition.mockReset();
  mocks.startAddition.mockReset();
  mocks.finishAddition.mockReset();
  mocks.removeSecondFactor.mockReset();
  mocks.sendNotification.mockReset();
  mocks.cookies.clear();
  mocks.cookies.set("login_access_token", { value: "access", options: {} });
  mocks.cookies.set("login_refresh_token", { value: "refresh", options: {} });
});

describe("人のブラウザからの送信と確かめられないとき", () => {
  it("どの入口も、モジュールを呼ばずに rejected を返す(AUTH-042、AUTH-044)", async () => {
    mocks.isHumanRequest.mockResolvedValue(false);
    const fields = form({
      factorId: "factor-1",
      password: "pw",
      code: "123456",
    });

    expect(
      await submitReauthentication(initialReauthenticationFormState, fields),
    ).toEqual({ status: "rejected" });
    expect(await submitAdditionStart()).toEqual({ status: "rejected" });
    expect(
      await submitAdditionFinish(initialAdditionFinishFormState, fields),
    ).toEqual({ status: "rejected" });
    expect(await submitRemoval(initialRemovalFormState, fields)).toEqual({
      status: "rejected",
    });
    expect(mocks.reauthenticateForAddition).not.toHaveBeenCalled();
    expect(mocks.startAddition).not.toHaveBeenCalled();
    expect(mocks.finishAddition).not.toHaveBeenCalled();
    expect(mocks.removeSecondFactor).not.toHaveBeenCalled();
  });
});

describe("submitReauthentication", () => {
  it("コードの空白を除いて渡し、確かめ直しが通ったら、新しいトークンを置いて、手段の画面を開き直す(FR-251)", async () => {
    mocks.reauthenticateForAddition.mockResolvedValue({
      status: "reauthenticated",
      tokens: newTokens,
    });

    await expect(
      submitReauthentication(
        initialReauthenticationFormState,
        form({ password: "pw", code: "123 456" }),
      ),
    ).rejects.toThrow(/^redirect:\/second-factor\/methods$/);

    expect(mocks.reauthenticateForAddition).toHaveBeenCalledWith(
      { accessToken: "access", refreshToken: "refresh" },
      "pw",
      "123456",
      "203.0.113.7",
    );
    expect(cookieValues()).toEqual({
      accessToken: "new-access",
      refreshToken: "new-refresh",
    });
  });

  it("コードが合ったあとに失敗したとき(tokens がある)は、失敗の結果でも、新しいトークンを Cookie に書く", async () => {
    mocks.reauthenticateForAddition.mockResolvedValue({
      status: "not_signed_in",
      tokens: newTokens,
    });

    expect(
      await submitReauthentication(
        initialReauthenticationFormState,
        form({ password: "pw", code: "123456" }),
      ),
    ).toEqual({ status: "not_signed_in" });
    expect(cookieValues()).toEqual({
      accessToken: "new-access",
      refreshToken: "new-refresh",
    });
  });

  it("パスワードかコードが違うとき(tokens がない)は、Cookie を変えない", async () => {
    mocks.reauthenticateForAddition.mockResolvedValue({ status: "failed" });

    expect(
      await submitReauthentication(
        initialReauthenticationFormState,
        form({ password: "pw", code: "123456" }),
      ),
    ).toEqual({ status: "failed" });
    expect(cookieValues()).toEqual({
      accessToken: "access",
      refreshToken: "refresh",
    });
  });

  it("ログインの状態の Cookie がないときは、モジュールを呼ばずに not_signed_in を返す", async () => {
    mocks.cookies.clear();

    expect(
      await submitReauthentication(
        initialReauthenticationFormState,
        form({ password: "pw", code: "123456" }),
      ),
    ).toEqual({ status: "not_signed_in" });
    expect(mocks.reauthenticateForAddition).not.toHaveBeenCalled();
  });
});

describe("submitAdditionFinish", () => {
  it("追加を終えたら、新しいトークンを置き、登録の知らせを送って、手段の画面を開き直す(FR-226、FR-228)", async () => {
    mocks.finishAddition.mockResolvedValue({
      status: "added",
      tokens: newTokens,
      notificationIds: ["notification-1"],
    });

    await expect(
      submitAdditionFinish(
        initialAdditionFinishFormState,
        form({ factorId: "factor-2", code: "123 456" }),
      ),
    ).rejects.toThrow(/^redirect:\/second-factor\/methods$/);

    expect(mocks.finishAddition).toHaveBeenCalledWith(
      { accessToken: "access", refreshToken: "refresh" },
      "factor-2",
      "123456",
      "203.0.113.7",
    );
    expect(cookieValues().refreshToken).toBe("new-refresh");
    expect(mocks.sendNotification).toHaveBeenCalledWith("notification-1");
  });

  it("手段は登録されたが、この画面のログインが消えていたとき(rejected)は、新しいトークンを書き、記録した知らせを送って、failed を返す", async () => {
    mocks.finishAddition.mockResolvedValue({
      status: "rejected",
      tokens: newTokens,
      notificationIds: ["notification-1"],
    });

    expect(
      await submitAdditionFinish(
        initialAdditionFinishFormState,
        form({ factorId: "factor-2", code: "123456" }),
      ),
    ).toEqual({ status: "failed" });
    expect(cookieValues().refreshToken).toBe("new-refresh");
    expect(mocks.sendNotification).toHaveBeenCalledWith("notification-1");
  });

  it("コードを受け付けなかったとき(invalid_code)は、Cookie を変えずに、その状態を返す", async () => {
    mocks.finishAddition.mockResolvedValue({ status: "invalid_code" });

    expect(
      await submitAdditionFinish(
        initialAdditionFinishFormState,
        form({ factorId: "factor-2", code: "123456" }),
      ),
    ).toEqual({ status: "invalid_code" });
    expect(cookieValues().refreshToken).toBe("refresh");
  });
});

describe("submitRemoval", () => {
  it("消したら、新しいトークンを置き、削除の知らせを送って、手段の画面を開き直す(FR-228、FR-244、FR-250)", async () => {
    mocks.removeSecondFactor.mockResolvedValue({
      status: "removed",
      tokens: newTokens,
      notificationIds: ["notification-1"],
    });

    await expect(
      submitRemoval(
        initialRemovalFormState,
        form({ factorId: "factor-1", password: "pw", code: "123 456" }),
      ),
    ).rejects.toThrow(/^redirect:\/second-factor\/methods$/);

    expect(mocks.removeSecondFactor).toHaveBeenCalledWith(
      { accessToken: "access", refreshToken: "refresh" },
      "factor-1",
      "pw",
      "123456",
      "203.0.113.7",
    );
    expect(cookieValues().refreshToken).toBe("new-refresh");
    expect(mocks.sendNotification).toHaveBeenCalledWith("notification-1");
  });

  it.each(["rejected", "last_factor", "not_found"] as const)(
    "コードが合ったあとに消せなかったとき(%s)も、新しいトークンを Cookie に書き、知らせは送らない",
    async (status) => {
      mocks.removeSecondFactor.mockResolvedValue({ status, tokens: newTokens });

      expect(
        await submitRemoval(
          initialRemovalFormState,
          form({ factorId: "factor-1", password: "pw", code: "123456" }),
        ),
      ).toEqual({ status: status === "rejected" ? "failed" : status });
      expect(cookieValues()).toEqual({
        accessToken: "new-access",
        refreshToken: "new-refresh",
      });
      expect(mocks.sendNotification).not.toHaveBeenCalled();
    },
  );

  it("パスワードかコードが違うとき(tokens がない)は、Cookie を変えない", async () => {
    mocks.removeSecondFactor.mockResolvedValue({ status: "failed" });

    expect(
      await submitRemoval(
        initialRemovalFormState,
        form({ factorId: "factor-1", password: "pw", code: "123456" }),
      ),
    ).toEqual({ status: "failed" });
    expect(cookieValues().refreshToken).toBe("refresh");
  });
});
