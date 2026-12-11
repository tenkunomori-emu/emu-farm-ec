"use server";

import { redirect } from "next/navigation";

import { ADMIN_LOGIN_PATH } from "@/modules/account";
import {
  checkShippingRateCsv,
  decodeShippingRateCsv,
  importShippingRateTable,
} from "@/modules/product";

import { adminAccessToken } from "../access-token";
import {
  SHIPPING_RATES_ADMIN_PATH,
  SHIPPING_RATES_FILE_MAX_BYTES,
  type ShippingRatesPreviewState,
} from "./state";

// 運賃表の取り込み(SCR-050)の入口(基本設計書の SYS-050)。入力を受け取り、モジュールを呼ぶだけにする。
// 状態を変える操作は、GET では受けず、送り元を確かめる Server Actions で受ける(AUTH-002)。
// 2段階目を終えた管理者かは、求めのたびに確かめ(AUTH-030)、モジュールとデータベースの関数でも確かめる(AUTH-039、SYS-018)。
// 取り込みは2段階で行う。まず、ファイルを読んで中身を示し(FR-029 の「取り込む前に中身を画面に示す」)、
// 管理者が確かめてから、示した CSV を送り直して取り込む。取り込むときも、CSV をもう一度確かめる。

// ファイルを読み、取り込む前に中身を示す。何も書き込まない。
export async function previewShippingRates(
  _previous: ShippingRatesPreviewState,
  formData: FormData,
): Promise<ShippingRatesPreviewState> {
  await adminAccessToken();
  const checkedOn = text(formData.get("checkedOn"));
  const file = formData.get("file");
  if (
    !(file instanceof File) ||
    file.size === 0 ||
    file.size > SHIPPING_RATES_FILE_MAX_BYTES
  ) {
    return { status: "invalid_file", checkedOn };
  }
  const csv = decodeShippingRateCsv(new Uint8Array(await file.arrayBuffer()));
  if (csv === null) {
    return { status: "invalid_file", checkedOn };
  }
  const checked = checkShippingRateCsv(csv, checkedOn);
  switch (checked.status) {
    case "valid":
      return {
        status: "preview",
        checkedOn: checked.checkedOn,
        csv,
        content: checked.content,
      };
    case "invalid_csv":
      return { status: "invalid_csv", checkedOn, errors: checked.errors };
    case "invalid_checked_on":
      return { status: "invalid_checked_on", checkedOn };
  }
}

// 中身を示した CSV を取り込む(FR-029)。結果は、このページに戻って示す。
export async function submitShippingRateImport(
  formData: FormData,
): Promise<void> {
  const accessToken = await adminAccessToken();
  const result = await importShippingRateTable(
    accessToken,
    text(formData.get("csv")),
    text(formData.get("checkedOn")),
  );
  switch (result.status) {
    case "imported":
      redirect(`${SHIPPING_RATES_ADMIN_PATH}?result=imported`);
    case "invalid_csv":
    case "invalid_checked_on":
      redirect(`${SHIPPING_RATES_ADMIN_PATH}?result=invalid`);
    case "not_admin":
      redirect(ADMIN_LOGIN_PATH);
  }
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
