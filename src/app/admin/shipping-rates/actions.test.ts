import { beforeEach, describe, expect, it, vi } from "vitest";

// 入口は、入力を受け取り、モジュールを呼ぶだけである(SYS-050)。入力の確かめと、データベースの結果の分け方は、モジュールの単体テスト
// (src/modules/product/shipping-table.test.ts)で確かめる。ここでは、モジュールと Next.js を置き換え、運賃表の管理(SCR-050)の入口が、
// フォームの値をモジュールへ渡す形と、結果ごとの移り先を確かめる。

const mocks = vi.hoisted(() => ({
  adminAccessToken: vi.fn(),
  saveShippingZone: vi.fn(),
  deleteShippingZone: vi.fn(),
  replaceShippingZonePrefectures: vi.fn(),
  saveShippingBoxSize: vi.fn(),
  deleteShippingBoxSize: vi.fn(),
  replaceShippingRates: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/modules/account", () => ({ ADMIN_LOGIN_PATH: "/admin/login" }));
vi.mock("@/modules/product", () => ({
  saveShippingZone: mocks.saveShippingZone,
  deleteShippingZone: mocks.deleteShippingZone,
  replaceShippingZonePrefectures: mocks.replaceShippingZonePrefectures,
  saveShippingBoxSize: mocks.saveShippingBoxSize,
  deleteShippingBoxSize: mocks.deleteShippingBoxSize,
  replaceShippingRates: mocks.replaceShippingRates,
}));
vi.mock("../access-token", () => ({
  adminAccessToken: mocks.adminAccessToken,
}));

import {
  submitShippingBoxSize,
  submitShippingBoxSizeDeletion,
  submitShippingRates,
  submitShippingZone,
  submitShippingZoneDeletion,
  submitShippingZonePrefectures,
} from "./actions";

const ZONE_A = "40000000-0000-4000-8000-000000000001";
const ZONE_B = "40000000-0000-4000-8000-000000000002";
const BOX = "50000000-0000-4000-8000-000000000001";

// どのフォームも、画面を読み込んだときの運賃表の版を送る。
function form(values: Record<string, string>): FormData {
  const formData = new FormData();
  formData.set("revision", "7");
  for (const [name, value] of Object.entries(values)) {
    formData.set(name, value);
  }
  return formData;
}

const back = (result: string) =>
  `redirect:/admin/shipping-rates?result=${result}`;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.adminAccessToken.mockResolvedValue("access-token");
});

describe("地域と箱のサイズの保存", () => {
  it("id が空のフォームは、新しく足すものとして渡す", async () => {
    mocks.saveShippingZone.mockResolvedValue({ status: "saved" });
    await expect(
      submitShippingZone(form({ id: "", name: "関東", sortOrder: "1" })),
    ).rejects.toThrow(back("zone_saved"));
    expect(mocks.saveShippingZone).toHaveBeenCalledWith("access-token", "7", {
      id: null,
      name: "関東",
      sortOrder: "1",
    });
  });

  it("id があるフォームは、その id を渡す", async () => {
    mocks.saveShippingBoxSize.mockResolvedValue({ status: "saved" });
    await expect(
      submitShippingBoxSize(
        form({ id: BOX, name: "60サイズ", sortOrder: "2" }),
      ),
    ).rejects.toThrow(back("box_size_saved"));
    expect(mocks.saveShippingBoxSize).toHaveBeenCalledWith(
      "access-token",
      "7",
      {
        id: BOX,
        name: "60サイズ",
        sortOrder: "2",
      },
    );
  });

  it.each(["invalid", "duplicate", "not_found"])(
    "結果が %s のときは、その結果を示すページに戻る",
    async (status) => {
      mocks.saveShippingZone.mockResolvedValue({ status });
      mocks.saveShippingBoxSize.mockResolvedValue({ status });
      await expect(submitShippingZone(form({}))).rejects.toThrow(
        back(`zone_${status}`),
      );
      await expect(submitShippingBoxSize(form({}))).rejects.toThrow(
        back(`box_size_${status}`),
      );
    },
  );
});

describe("地域と箱のサイズを消す", () => {
  it.each(["deleted", "in_use", "not_found"])(
    "結果が %s のときは、その結果を示すページに戻る",
    async (status) => {
      mocks.deleteShippingZone.mockResolvedValue({ status });
      mocks.deleteShippingBoxSize.mockResolvedValue({ status });
      await expect(
        submitShippingZoneDeletion(form({ id: ZONE_A })),
      ).rejects.toThrow(back(`zone_${status}`));
      expect(mocks.deleteShippingZone).toHaveBeenCalledWith(
        "access-token",
        "7",
        ZONE_A,
      );
      await expect(
        submitShippingBoxSizeDeletion(form({ id: BOX })),
      ).rejects.toThrow(back(`box_size_${status}`));
      expect(mocks.deleteShippingBoxSize).toHaveBeenCalledWith(
        "access-token",
        "7",
        BOX,
      );
    },
  );
});

describe("都道府県が入る地域の置き換え", () => {
  it("47の都道府県を、番号の順に、選ばれた地域の id とともに渡す(送られなかった都道府県は、空にする)", async () => {
    mocks.replaceShippingZonePrefectures.mockResolvedValue({ status: "saved" });
    await expect(
      submitShippingZonePrefectures(
        form({ "zone-1": ZONE_A, "zone-13": "", "zone-47": ZONE_B }),
      ),
    ).rejects.toThrow(back("prefectures_saved"));
    const assignments = mocks.replaceShippingZonePrefectures.mock.calls[0][2];
    expect(mocks.replaceShippingZonePrefectures.mock.calls[0][1]).toBe("7");
    expect(assignments).toHaveLength(47);
    expect(assignments[0]).toEqual({ prefectureCode: 1, zoneId: ZONE_A });
    expect(assignments[12]).toEqual({ prefectureCode: 13, zoneId: "" });
    expect(assignments[21]).toEqual({ prefectureCode: 22, zoneId: "" });
    expect(assignments[46]).toEqual({ prefectureCode: 47, zoneId: ZONE_B });
  });

  it.each(["invalid", "not_found"])(
    "結果が %s のときは、保存していないことを示すページに戻る",
    async (status) => {
      mocks.replaceShippingZonePrefectures.mockResolvedValue({ status });
      await expect(submitShippingZonePrefectures(form({}))).rejects.toThrow(
        back("prefectures_invalid"),
      );
    },
  );
});

describe("送料の置き換え", () => {
  it("rate:<発送元>:<送り先> の入力欄だけを、額の文字のまま渡す", async () => {
    mocks.replaceShippingRates.mockResolvedValue({ status: "saved" });
    await expect(
      submitShippingRates(
        form({
          boxSizeId: BOX,
          [`rate:${ZONE_A}:${ZONE_B}`]: "1200",
          [`rate:${ZONE_B}:${ZONE_A}`]: "",
          "rate:broken": "1",
          other: "1",
        }),
      ),
    ).rejects.toThrow(back("rates_saved"));
    expect(mocks.replaceShippingRates).toHaveBeenCalledWith(
      "access-token",
      "7",
      BOX,
      [
        { fromZoneId: ZONE_A, toZoneId: ZONE_B, amount: "1200" },
        { fromZoneId: ZONE_B, toZoneId: ZONE_A, amount: "" },
      ],
    );
  });

  it.each([
    ["invalid", "rates_invalid"],
    ["not_found", "box_size_not_found"],
  ])("結果が %s のときは、%s を示すページに戻る", async (status, result) => {
    mocks.replaceShippingRates.mockResolvedValue({ status });
    await expect(submitShippingRates(form({}))).rejects.toThrow(back(result));
  });
});

describe("ほかの画面で運賃表が変わっていたとき", () => {
  it("どの操作も、モジュールが stale を返したときは、保存していないことを示すページに戻る", async () => {
    for (const mock of [
      mocks.saveShippingZone,
      mocks.deleteShippingZone,
      mocks.replaceShippingZonePrefectures,
      mocks.saveShippingBoxSize,
      mocks.deleteShippingBoxSize,
      mocks.replaceShippingRates,
    ]) {
      mock.mockResolvedValue({ status: "stale" });
    }
    for (const submit of [
      submitShippingZone,
      submitShippingZoneDeletion,
      submitShippingZonePrefectures,
      submitShippingBoxSize,
      submitShippingBoxSizeDeletion,
      submitShippingRates,
    ]) {
      await expect(submit(form({}))).rejects.toThrow(back("stale"));
    }
  });

  it("版を送らないフォームは、空の版として渡す(モジュールが、保存しない)", async () => {
    mocks.deleteShippingZone.mockResolvedValue({ status: "stale" });
    const formData = new FormData();
    formData.set("id", ZONE_A);
    await expect(submitShippingZoneDeletion(formData)).rejects.toThrow(
      back("stale"),
    );
    expect(mocks.deleteShippingZone).toHaveBeenCalledWith(
      "access-token",
      "",
      ZONE_A,
    );
  });
});

describe("管理者でないとき", () => {
  it("どの操作も、モジュールが not_admin を返したときは、管理者の入口へ移す", async () => {
    for (const mock of [
      mocks.saveShippingZone,
      mocks.deleteShippingZone,
      mocks.replaceShippingZonePrefectures,
      mocks.saveShippingBoxSize,
      mocks.deleteShippingBoxSize,
      mocks.replaceShippingRates,
    ]) {
      mock.mockResolvedValue({ status: "not_admin" });
    }
    for (const submit of [
      submitShippingZone,
      submitShippingZoneDeletion,
      submitShippingZonePrefectures,
      submitShippingBoxSize,
      submitShippingBoxSizeDeletion,
      submitShippingRates,
    ]) {
      await expect(submit(form({}))).rejects.toThrow("redirect:/admin/login");
    }
  });

  it("求めのたびの確かめ(adminAccessToken)が移したときは、モジュールを呼ばない", async () => {
    mocks.adminAccessToken.mockRejectedValue(
      new Error("redirect:/admin/login"),
    );
    await expect(submitShippingRates(form({}))).rejects.toThrow(
      "redirect:/admin/login",
    );
    expect(mocks.replaceShippingRates).not.toHaveBeenCalled();
  });
});
