import { afterEach, describe, expect, it, vi } from "vitest";

import { type BotCheckDeps, isHumanRequest } from "./bot-check";

const human = { isBot: false, isVerifiedBot: false };

function deps(overrides: Partial<BotCheckDeps>): BotCheckDeps {
  return {
    appEnv: "production",
    onVercel: true,
    checkBotId: vi.fn().mockResolvedValue(human),
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("isHumanRequest", () => {
  it("ローカルと CI(APP_ENV が development で、Vercel の上でない)では、BotID を呼ばずに通す(TST-016)", async () => {
    const d = deps({ appEnv: "development", onVercel: false });

    expect(await isHumanRequest(d)).toBe(true);
    expect(d.checkBotId).not.toHaveBeenCalled();
  });

  it("Vercel の上では、APP_ENV が development でも、BotID で確かめる", async () => {
    const d = deps({
      appEnv: "development",
      onVercel: true,
      checkBotId: vi.fn().mockResolvedValue({ ...human, isBot: true }),
    });

    expect(await isHumanRequest(d)).toBe(false);
    expect(d.checkBotId).toHaveBeenCalledTimes(1);
  });

  it.each([["staging"], ["production"], [undefined], [""], ["test"]])(
    "APP_ENV が %s のときは、Vercel の上でなくても、BotID で確かめる",
    async (appEnv) => {
      const d = deps({ appEnv, onVercel: false });

      expect(await isHumanRequest(d)).toBe(true);
      expect(d.checkBotId).toHaveBeenCalledTimes(1);
    },
  );

  it("機械と判定されたリクエストは、受け付けない(AUTH-042)", async () => {
    const d = deps({
      checkBotId: vi.fn().mockResolvedValue({ ...human, isBot: true }),
    });

    expect(await isHumanRequest(d)).toBe(false);
  });

  it("名乗りが確かめられた機械(検索エンジンなど)のリクエストも、受け付けない", async () => {
    const d = deps({
      checkBotId: vi
        .fn()
        .mockResolvedValue({ isBot: false, isVerifiedBot: true }),
    });

    expect(await isHumanRequest(d)).toBe(false);
  });

  it("BotID の確認に失敗したときは、受け付けず、ログに残す", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const d = deps({
      checkBotId: vi.fn().mockRejectedValue(new Error("BotID に接続できない")),
    });

    expect(await isHumanRequest(d)).toBe(false);
    expect(logged).toHaveBeenCalledTimes(1);
  });
});
