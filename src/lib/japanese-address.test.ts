import { describe, expect, it } from "vitest";

import { formatAddress } from "./japanese-address";

describe("formatAddress", () => {
  it("郵便番号にハイフンを入れ、都道府県の名前と住所をつなげる", () => {
    expect(
      formatAddress({
        postalCode: "1000001",
        prefectureCode: 13,
        addressLine: "千代田区千代田1-1",
        building: null,
      }),
    ).toBe("〒100-0001 東京都千代田区千代田1-1");
  });

  it("建物名があるときは、空白を空けて続ける", () => {
    expect(
      formatAddress({
        postalCode: "9000001",
        prefectureCode: 47,
        addressLine: "那覇市1-1",
        building: "テストビル 2階",
      }),
    ).toBe("〒900-0001 沖縄県那覇市1-1 テストビル 2階");
  });
});
