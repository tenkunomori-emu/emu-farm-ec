import { beforeEach, describe, expect, it, vi } from "vitest";

// 入口は、入力を受け取り、モジュールを呼ぶだけである(SYS-050)。CSV の確かめと、データベースの結果の分け方は、モジュールの単体テスト
// (src/modules/product/shipping-rate-table.test.ts、shipping-rate-csv.test.ts)で確かめる。ここでは、モジュールと Next.js を置き換え、
// 運賃表の取り込み(SCR-050)の入口が、フォームの値をモジュールへ渡す形と、結果ごとの返す値と移り先を確かめる。

const mocks = vi.hoisted(() => ({
  adminAccessToken: vi.fn(),
  checkShippingRateCsv: vi.fn(),
  decodeShippingRateCsv: vi.fn(),
  importShippingRateTable: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/modules/account", () => ({ ADMIN_LOGIN_PATH: "/admin/login" }));
vi.mock("@/modules/product", () => ({
  checkShippingRateCsv: mocks.checkShippingRateCsv,
  decodeShippingRateCsv: mocks.decodeShippingRateCsv,
  importShippingRateTable: mocks.importShippingRateTable,
}));
vi.mock("../access-token", () => ({
  adminAccessToken: mocks.adminAccessToken,
}));

import { previewShippingRates, submitShippingRateImport } from "./actions";
import { initialShippingRatesPreviewState } from "./state";

const content = { rates: [], intraPrefectureRates: [], coolFees: [] };

function previewForm(file: File | null, checkedOn = "2026-12-11"): FormData {
  const formData = new FormData();
  if (file) {
    formData.set("file", file);
  }
  formData.set("checkedOn", checkedOn);
  return formData;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.adminAccessToken.mockResolvedValue("access-token");
  mocks.decodeShippingRateCsv.mockReturnValue("csv-text");
});

describe("取り込む前に中身を示す", () => {
  it("ファイルを文字に直して確かめ、中身と、取り込むときに送り直す CSV を返す(FR-029)", async () => {
    mocks.checkShippingRateCsv.mockReturnValue({
      status: "valid",
      content,
      checkedOn: "2026-12-11",
    });
    await expect(
      previewShippingRates(
        initialShippingRatesPreviewState,
        previewForm(new File(["a,b"], "rates.csv")),
      ),
    ).resolves.toEqual({
      status: "preview",
      checkedOn: "2026-12-11",
      csv: "csv-text",
      content,
    });
    expect(mocks.checkShippingRateCsv).toHaveBeenCalledWith(
      "csv-text",
      "2026-12-11",
    );
    expect(mocks.importShippingRateTable).not.toHaveBeenCalled();
  });

  it("CSV の誤りと、確かめた日の誤りは、入れた日とともに返す", async () => {
    mocks.checkShippingRateCsv.mockReturnValue({
      status: "invalid_csv",
      errors: ["2行目: …"],
    });
    await expect(
      previewShippingRates(
        initialShippingRatesPreviewState,
        previewForm(new File(["a"], "rates.csv"), "2026-12-01"),
      ),
    ).resolves.toEqual({
      status: "invalid_csv",
      checkedOn: "2026-12-01",
      errors: ["2行目: …"],
    });

    mocks.checkShippingRateCsv.mockReturnValue({
      status: "invalid_checked_on",
    });
    await expect(
      previewShippingRates(
        initialShippingRatesPreviewState,
        previewForm(new File(["a"], "rates.csv"), "2999-01-01"),
      ),
    ).resolves.toEqual({
      status: "invalid_checked_on",
      checkedOn: "2999-01-01",
    });
  });

  it("ファイルがない、空、100KB を超える、文字コードを読めないときは、invalid_file を返す", async () => {
    const cases = [
      null,
      new File([], "empty.csv"),
      new File([new Uint8Array(100_001)], "large.csv"),
    ];
    for (const file of cases) {
      await expect(
        previewShippingRates(
          initialShippingRatesPreviewState,
          previewForm(file),
        ),
      ).resolves.toEqual({ status: "invalid_file", checkedOn: "2026-12-11" });
    }
    mocks.decodeShippingRateCsv.mockReturnValue(null);
    await expect(
      previewShippingRates(
        initialShippingRatesPreviewState,
        previewForm(new File(["a"], "rates.csv")),
      ),
    ).resolves.toEqual({ status: "invalid_file", checkedOn: "2026-12-11" });
    expect(mocks.checkShippingRateCsv).not.toHaveBeenCalled();
  });

  it("管理者でないときは、adminAccessToken が移すため、ファイルを読まない", async () => {
    mocks.adminAccessToken.mockRejectedValue(
      new Error("redirect:/admin/login"),
    );
    await expect(
      previewShippingRates(
        initialShippingRatesPreviewState,
        previewForm(new File(["a"], "rates.csv")),
      ),
    ).rejects.toThrow("redirect:/admin/login");
    expect(mocks.decodeShippingRateCsv).not.toHaveBeenCalled();
  });
});

describe("取り込み", () => {
  function importForm(): FormData {
    const formData = new FormData();
    formData.set("csv", "csv-text");
    formData.set("checkedOn", "2026-12-11");
    return formData;
  }

  it("示した CSV と確かめた日を、この画面のアクセストークンとともに渡し、取り込んだら結果を示す(FR-029)", async () => {
    mocks.importShippingRateTable.mockResolvedValue({ status: "imported" });
    await expect(submitShippingRateImport(importForm())).rejects.toThrow(
      "redirect:/admin/shipping-rates?result=imported",
    );
    expect(mocks.importShippingRateTable).toHaveBeenCalledWith(
      "access-token",
      "csv-text",
      "2026-12-11",
    );
  });

  it("取り込めなかったときは、取り込めなかったことを示す", async () => {
    for (const result of [
      { status: "invalid_csv", errors: [] },
      { status: "invalid_checked_on" },
    ]) {
      mocks.importShippingRateTable.mockResolvedValue(result);
      await expect(submitShippingRateImport(importForm())).rejects.toThrow(
        "redirect:/admin/shipping-rates?result=invalid",
      );
    }
  });

  it("管理者でないと分かったときは、管理者の入口へ移す", async () => {
    mocks.importShippingRateTable.mockResolvedValue({ status: "not_admin" });
    await expect(submitShippingRateImport(importForm())).rejects.toThrow(
      "redirect:/admin/login",
    );
  });
});
