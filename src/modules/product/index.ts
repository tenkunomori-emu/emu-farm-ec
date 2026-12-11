import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { createPublicClient } from "@/lib/supabase/public";
import { getSignedInAccount } from "@/modules/account";

import * as shippingRateTable from "./shipping-rate-table";

// 商品と送料(基本設計書の SYS-035)。運賃表(ENT-010、ENT-011、ENT-035)のデータを持つ。
// 商品、在庫、送料の計算は、「出品と商品ページ」の続きの Issue で足す。

export type {
  ShippingRateTableContent,
  ParseShippingRateCsvResult,
} from "./shipping-rate-csv";
export {
  COOL_ROW_LABEL,
  COOL_SIZES,
  decodeShippingRateCsv,
  formatShippingRateCsv,
  SHIPPING_REGIONS,
  SHIPPING_SIZES,
} from "./shipping-rate-csv";
export { shippingRateRowsFromOrigin } from "./shipping-rate-rows";
export type {
  ImportShippingRateTableResult,
  ShippingRateTable,
} from "./shipping-rate-table";
export { todayInJapan } from "./shipping-rate-table";
export {
  prefecturesOfShippingRegion,
  shippingRegionOfPrefecture,
} from "./shipping-regions";

// 運賃表を読む(SCR-050、SCR-012。FR-029、FR-030)。だれでも読めるため、ログインしていない人の立場で読む。
export function getShippingRateTable(): Promise<shippingRateTable.ShippingRateTable> {
  return shippingRateTable.getShippingRateTable({ createPublicClient });
}

// 取り込む前に、CSV と確かめた日を確かめる(SCR-050。FR-029)。何も書き込まない。
export function checkShippingRateCsv(csv: string, checkedOn: string) {
  return shippingRateTable.checkShippingRateCsv(
    { todayInJapan: () => shippingRateTable.todayInJapan() },
    csv,
    checkedOn,
  );
}

// CSV を取り込み、運賃表をまとめて置き換える(SCR-050。FR-029)。
export function importShippingRateTable(
  accessToken: string,
  csv: string,
  checkedOn: string,
): Promise<shippingRateTable.ImportShippingRateTableResult> {
  return shippingRateTable.importShippingRateTable(
    {
      db: createAdminClient(),
      getSignedInAccount,
      todayInJapan: () => shippingRateTable.todayInJapan(),
    },
    accessToken,
    csv,
    checkedOn,
  );
}
