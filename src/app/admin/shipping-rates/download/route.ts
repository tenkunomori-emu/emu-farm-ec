import { requireSignedInAdmin } from "@/lib/current-admin";
import { formatShippingRateCsv, getShippingRateTable } from "@/modules/product";

// 今の運賃表を、取り込みと同じ形の CSV で返す(SCR-050。FR-029)。管理者が、改定された額だけを直して取り込めるようにするためである。
// 何も変えない読み取りのため、GET で受ける。運賃表はだれでも読めるが、管理者の画面の一部として、2段階目を終えた管理者だけに返す
// (AUTH-008、AUTH-013)。表計算ソフトが UTF-8 と分かるよう、先頭に BOM を付ける。
export async function GET(): Promise<Response> {
  await requireSignedInAdmin();
  const table = await getShippingRateTable();
  const csv = formatShippingRateCsv(table.content);
  return new Response(`﻿${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="shipping-rates-${table.checkedOn}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
