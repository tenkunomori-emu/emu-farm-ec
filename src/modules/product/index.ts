import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { createPublicClient } from "@/lib/supabase/public";
import { getSignedInAccount } from "@/modules/account";

import * as shippingTable from "./shipping-table";

// 商品と送料(基本設計書の SYS-035)。運賃表(ENT-010、ENT-011、ENT-034)のデータを持つ。
// 商品、在庫、送料の計算は、「出品と商品ページ」の続きの Issue で足す。

export type {
  DeleteShippingItemResult,
  ReplaceShippingResult,
  SaveShippingItemResult,
  ShippingMethod,
  ShippingItemInput,
  ShippingRate,
  ShippingTable,
  ShippingZone,
} from "./shipping-table";
export {
  SHIPPING_NAME_MAX_LENGTH,
  SHIPPING_RATE_MAX,
  SHIPPING_SORT_ORDER_MAX,
} from "./shipping-table";

function writeDeps(): shippingTable.ShippingTableWriteDeps {
  return { db: createAdminClient(), getSignedInAccount };
}

// 運賃表を読む(SCR-050、SCR-012。FR-029、FR-030)。だれでも読めるため、ログインしていない人の立場で読む。
export function getShippingTable(): Promise<shippingTable.ShippingTable> {
  return shippingTable.getShippingTable({ createPublicClient });
}

// 地域を足す、または、名前と並び順を変える(SCR-050。FR-029)。
export function saveShippingZone(
  accessToken: string,
  revision: string,
  input: shippingTable.ShippingItemInput,
): Promise<shippingTable.SaveShippingItemResult> {
  return shippingTable.saveShippingZone(
    writeDeps(),
    accessToken,
    revision,
    input,
  );
}

// 地域を消す(SCR-050。FR-029)。
export function deleteShippingZone(
  accessToken: string,
  revision: string,
  zoneId: string,
): Promise<shippingTable.DeleteShippingItemResult> {
  return shippingTable.deleteShippingZone(
    writeDeps(),
    accessToken,
    revision,
    zoneId,
  );
}

// 都道府県が入る地域を、まとめて置き換える(SCR-050。FR-029)。
export function replaceShippingZonePrefectures(
  accessToken: string,
  revision: string,
  assignments: { prefectureCode: number; zoneId: string }[],
): Promise<shippingTable.ReplaceShippingResult> {
  return shippingTable.replaceShippingZonePrefectures(
    writeDeps(),
    accessToken,
    revision,
    assignments,
  );
}

// 配送方法を足す、または、名前と並び順を変える(SCR-050。FR-029)。
export function saveShippingMethod(
  accessToken: string,
  revision: string,
  input: shippingTable.ShippingItemInput,
): Promise<shippingTable.SaveShippingItemResult> {
  return shippingTable.saveShippingMethod(
    writeDeps(),
    accessToken,
    revision,
    input,
  );
}

// 配送方法を消す(SCR-050。FR-029)。
export function deleteShippingMethod(
  accessToken: string,
  revision: string,
  shippingMethodId: string,
): Promise<shippingTable.DeleteShippingItemResult> {
  return shippingTable.deleteShippingMethod(
    writeDeps(),
    accessToken,
    revision,
    shippingMethodId,
  );
}

// 1つの配送方法の送料を、まとめて置き換える(SCR-050。FR-029)。
export function replaceShippingRates(
  accessToken: string,
  revision: string,
  shippingMethodId: string,
  entries: { fromZoneId: string; toZoneId: string; amount: string }[],
): Promise<shippingTable.ReplaceShippingResult> {
  return shippingTable.replaceShippingRates(
    writeDeps(),
    accessToken,
    revision,
    shippingMethodId,
    entries,
  );
}
