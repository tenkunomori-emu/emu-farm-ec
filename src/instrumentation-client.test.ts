import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ initBotId: vi.fn() }));

vi.mock("botid/client/core", () => ({ initBotId: mocks.initBotId }));

beforeEach(() => {
  vi.resetModules();
  mocks.initBotId.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("BotID のブラウザ側の設定", () => {
  it.each(["production", "preview"])(
    "Vercel の上でビルドしたとき(NEXT_PUBLIC_VERCEL_ENV が %s)は、会員の登録の申し込み、ログイン、管理者のログイン、パスワードの再設定の申し込み、2段階認証の確認と手段の登録、生産者の招待の新しいリンクを送らせる求めの送信を、確かめる対象にする(AUTH-042、AUTH-044)",
    async (vercelEnv) => {
      vi.stubEnv("NEXT_PUBLIC_VERCEL_ENV", vercelEnv);

      await import("./instrumentation-client");

      expect(mocks.initBotId).toHaveBeenCalledTimes(1);
      expect(mocks.initBotId).toHaveBeenCalledWith({
        protect: [
          { path: "/signup", method: "POST" },
          { path: "/login", method: "POST" },
          { path: "/admin/login", method: "POST" },
          { path: "/password-reset", method: "POST" },
          { path: "/second-factor", method: "POST" },
          { path: "/second-factor/methods", method: "POST" },
          { path: "/producer-invitation", method: "POST" },
        ],
      });
    },
  );

  it("Vercel の上でないビルド(ローカルと CI)では、動かさない(TST-016)", async () => {
    vi.stubEnv("NEXT_PUBLIC_VERCEL_ENV", undefined);

    await import("./instrumentation-client");

    expect(mocks.initBotId).not.toHaveBeenCalled();
  });
});
