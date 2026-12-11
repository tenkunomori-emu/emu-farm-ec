import { beforeEach, describe, expect, it, vi } from "vitest";

// 入口は、入力を確かめ、モジュールを呼ぶだけである(SYS-050)。入力の確かめは、モジュールの単体テスト
// (src/modules/producer/profile.test.ts)で、書き込みの関数がログインの状態と役割を確かめることは、pgTAP のテスト
// (supabase/tests/database/producer_profiles.test.sql)で確かめる。ここでは、モジュールと Next.js を置き換え、
// 生産者の情報の画面(SCR-039)の入口の決まり(ログインしていないとき、入力の誤り、保存の結果ごとの行き先)を確かめる。

const mocks = vi.hoisted(() => ({
  getLoggedInMember: vi.fn(),
  saveProducerLegalNotice: vi.fn(),
  saveProducerPage: vi.fn(),
  saveProducerShippingOrigin: vi.fn(),
  saveProducerYamatoCreditContract: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/lib/current-member", () => ({
  getLoggedInMember: mocks.getLoggedInMember,
}));
vi.mock("@/modules/producer", async () => {
  const profile = await vi.importActual<
    typeof import("@/modules/producer/profile")
  >("@/modules/producer/profile");
  return {
    validateLegalNotice: profile.validateLegalNotice,
    validatePage: profile.validatePage,
    validateShippingOrigin: profile.validateShippingOrigin,
    validateYamatoCreditContract: profile.validateYamatoCreditContract,
    saveProducerLegalNotice: mocks.saveProducerLegalNotice,
    saveProducerPage: mocks.saveProducerPage,
    saveProducerShippingOrigin: mocks.saveProducerShippingOrigin,
    saveProducerYamatoCreditContract: mocks.saveProducerYamatoCreditContract,
  };
});

import {
  saveLegalNoticeAction,
  savePageAction,
  saveShippingOriginAction,
  saveYamatoCreditContractAction,
} from "./actions";

const member = { memberId: "member-1", accessToken: "access-1" };
const idle = { status: "idle" } as const;

function form(values: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(values)) {
    formData.set(key, value);
  }
  return formData;
}

const legalNotice = {
  sellerType: "corporation",
  sellerName: "株式会社 天空",
  representativeName: "山田 花子",
  postalCode: "100-0001",
  prefectureCode: "13",
  addressLine: "千代田区千代田1-1",
  building: "",
  phone: "03-1111-2222",
};

beforeEach(() => {
  for (const mock of Object.values(mocks)) {
    mock.mockReset();
  }
  mocks.getLoggedInMember.mockResolvedValue(member);
});

describe("saveLegalNoticeAction", () => {
  it("確かめた値を、その人のアクセストークンで保存し、結果を示すページへ移る", async () => {
    mocks.saveProducerLegalNotice.mockResolvedValue("saved");
    await expect(
      saveLegalNoticeAction(idle, form(legalNotice)),
    ).rejects.toThrow("redirect:/producer/profile?result=legal_notice_saved");
    expect(mocks.saveProducerLegalNotice).toHaveBeenCalledWith("access-1", {
      sellerType: "corporation",
      sellerName: "株式会社 天空",
      representativeName: "山田 花子",
      postalCode: "1000001",
      prefectureCode: 13,
      addressLine: "千代田区千代田1-1",
      building: null,
      phone: "0311112222",
    });
  });

  it("入力に誤りがあるときは、保存せず、誤りと入れた値を返す", async () => {
    const input = { ...legalNotice, sellerName: "" };
    await expect(saveLegalNoticeAction(idle, form(input))).resolves.toEqual({
      status: "invalid",
      errors: { sellerName: "required" },
      input,
    });
    expect(mocks.saveProducerLegalNotice).not.toHaveBeenCalled();
  });

  it("ログインしていないときは、保存せず、ページを開き直す(行き先は、ページの確かめに任せる)", async () => {
    mocks.getLoggedInMember.mockResolvedValue(null);
    await expect(
      saveLegalNoticeAction(idle, form(legalNotice)),
    ).rejects.toThrow("redirect:/producer/profile");
    expect(mocks.saveProducerLegalNotice).not.toHaveBeenCalled();
  });

  it("生産者でないときは、ページを開き直す", async () => {
    mocks.saveProducerLegalNotice.mockResolvedValue("not_producer");
    await expect(
      saveLegalNoticeAction(idle, form(legalNotice)),
    ).rejects.toThrow(/^redirect:\/producer\/profile$/);
  });

  it("データベースが断ったときは、入れた値を消さずに、項目のない誤りを返す", async () => {
    mocks.saveProducerLegalNotice.mockResolvedValue("invalid");
    await expect(
      saveLegalNoticeAction(idle, form(legalNotice)),
    ).resolves.toEqual({ status: "invalid", errors: {}, input: legalNotice });
  });
});

describe("savePageAction", () => {
  it("確かめた値を保存し、結果を示すページへ移る", async () => {
    mocks.saveProducerPage.mockResolvedValue("saved");
    await expect(
      savePageAction(
        idle,
        form({ displayName: " 天空の森 ", introduction: "" }),
      ),
    ).rejects.toThrow("redirect:/producer/profile?result=page_saved");
    expect(mocks.saveProducerPage).toHaveBeenCalledWith("access-1", {
      displayName: "天空の森",
      introduction: null,
    });
  });

  it("長すぎる表示名は、保存せずに誤りを返す", async () => {
    const input = { displayName: "あ".repeat(51), introduction: "" };
    await expect(savePageAction(idle, form(input))).resolves.toEqual({
      status: "invalid",
      errors: { displayName: "too_long" },
      input,
    });
    expect(mocks.saveProducerPage).not.toHaveBeenCalled();
  });
});

describe("saveShippingOriginAction", () => {
  it("都道府県の番号を保存し、結果を示すページへ移る", async () => {
    mocks.saveProducerShippingOrigin.mockResolvedValue("saved");
    await expect(
      saveShippingOriginAction(idle, form({ prefectureCode: "13" })),
    ).rejects.toThrow(
      "redirect:/producer/profile?result=shipping_origin_saved",
    );
    expect(mocks.saveProducerShippingOrigin).toHaveBeenCalledWith(
      "access-1",
      13,
    );
  });

  it("フォームに項目がないときは、空として扱い、保存せずに誤りを返す", async () => {
    await expect(
      saveShippingOriginAction(idle, new FormData()),
    ).resolves.toEqual({
      status: "invalid",
      errors: { prefectureCode: "required" },
      input: { prefectureCode: "" },
    });
    expect(mocks.saveProducerShippingOrigin).not.toHaveBeenCalled();
  });

  it("都道府県を選んでいないときは、保存せずに誤りを返す", async () => {
    await expect(
      saveShippingOriginAction(idle, form({ prefectureCode: "" })),
    ).resolves.toEqual({
      status: "invalid",
      errors: { prefectureCode: "required" },
      input: { prefectureCode: "" },
    });
    expect(mocks.saveProducerShippingOrigin).not.toHaveBeenCalled();
  });
});

describe("saveYamatoCreditContractAction", () => {
  it.each([
    ["yes", true],
    ["no", false],
  ] as const)(
    "%s を選んだときは、%s を保存し、結果を示すページへ移る",
    async (hasContract, value) => {
      mocks.saveProducerYamatoCreditContract.mockResolvedValue("saved");
      await expect(
        saveYamatoCreditContractAction(idle, form({ hasContract })),
      ).rejects.toThrow(
        "redirect:/producer/profile?result=yamato_credit_contract_saved",
      );
      expect(mocks.saveProducerYamatoCreditContract).toHaveBeenCalledWith(
        "access-1",
        value,
      );
    },
  );

  it("どちらも選んでいないときは、保存せずに誤りを返す", async () => {
    await expect(
      saveYamatoCreditContractAction(idle, new FormData()),
    ).resolves.toEqual({
      status: "invalid",
      errors: { hasContract: "choice_required" },
      input: { hasContract: "" },
    });
    expect(mocks.saveProducerYamatoCreditContract).not.toHaveBeenCalled();
  });

  it("生産者でないときは、ページを開き直す", async () => {
    mocks.saveProducerYamatoCreditContract.mockResolvedValue("not_producer");
    await expect(
      saveYamatoCreditContractAction(idle, form({ hasContract: "no" })),
    ).rejects.toThrow("redirect:/producer/profile");
  });

  it("ログインしていないときは、保存せずにページを開き直す", async () => {
    mocks.getLoggedInMember.mockResolvedValue(null);
    await expect(
      saveYamatoCreditContractAction(idle, form({ hasContract: "no" })),
    ).rejects.toThrow("redirect:/producer/profile");
    expect(mocks.saveProducerYamatoCreditContract).not.toHaveBeenCalled();
  });
});
