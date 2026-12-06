import { describe, expect, it, vi } from "vitest";

// 2段階認証の手段(SCR-028)の「サイトに戻る」の先の決まりを確かめる(基本設計書の AUTH-046)。

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("next/navigation", () => ({ redirect: () => {} }));
vi.mock("@/modules/notification", () => ({ sendNotification: vi.fn() }));
vi.mock("@/modules/account", async () => {
  const cookie = await vi.importActual<
    typeof import("@/modules/account/login-cookie")
  >("@/modules/account/login-cookie");
  return { ...cookie };
});

import { pathAfterMethods } from "./login-flow";

describe("pathAfterMethods", () => {
  it("会員は、生産者の画面へ戻す(手段を持つ会員は、生産者の役割を持つ会員だけである)", () => {
    expect(pathAfterMethods("member")).toBe("/producer");
  });

  it("管理者は、管理者の画面へ戻す", () => {
    expect(pathAfterMethods("admin")).toBe("/admin");
  });
});
