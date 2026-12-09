"use server";

import { redirect } from "next/navigation";

import { PREFECTURES } from "@/lib/japanese-address";
import { ADMIN_LOGIN_PATH } from "@/modules/account";
import {
  deleteShippingBoxSize,
  deleteShippingZone,
  replaceShippingRates,
  replaceShippingZonePrefectures,
  saveShippingBoxSize,
  saveShippingZone,
} from "@/modules/product";

import { adminAccessToken } from "../access-token";
import { SHIPPING_RATES_ADMIN_PATH, type ShippingRatesResult } from "./state";

// 運賃表の管理(SCR-050)の入口(基本設計書の SYS-050)。入力を受け取り、モジュールを呼ぶだけにする。
// 状態を変える操作は、GET では受けず、送り元を確かめる Server Actions で受ける(AUTH-002)。
// 2段階目を終えた管理者かは、求めのたびに確かめ(AUTH-030)、モジュールとデータベースの関数でも確かめる(AUTH-039、SYS-018)。
// どの操作も、画面を読み込んだときの運賃表の版を送る。ほかの画面で運賃表が変わっていたときは、保存せず、そのことを示す。
// 結果は、このページに戻って示す。

// 地域を足す、または、名前と並び順を変える(FR-029)。
export async function submitShippingZone(formData: FormData): Promise<void> {
  const accessToken = await adminAccessToken();
  const result = await saveShippingZone(
    accessToken,
    revisionOf(formData),
    itemInput(formData),
  );
  switch (result.status) {
    case "saved":
    case "invalid":
    case "duplicate":
    case "not_found":
      back(`zone_${result.status}`);
    case "stale":
      back("stale");
    case "not_admin":
      redirect(ADMIN_LOGIN_PATH);
  }
}

// 地域を消す(FR-029)。
export async function submitShippingZoneDeletion(
  formData: FormData,
): Promise<void> {
  const accessToken = await adminAccessToken();
  const result = await deleteShippingZone(
    accessToken,
    revisionOf(formData),
    text(formData.get("id")),
  );
  switch (result.status) {
    case "deleted":
    case "in_use":
    case "not_found":
      back(`zone_${result.status}`);
    case "stale":
      back("stale");
    case "not_admin":
      redirect(ADMIN_LOGIN_PATH);
  }
}

// 都道府県が入る地域を、まとめて置き換える(FR-029)。フォームは、都道府県ごとに、選んだ地域の id を送る。
export async function submitShippingZonePrefectures(
  formData: FormData,
): Promise<void> {
  const accessToken = await adminAccessToken();
  const assignments = PREFECTURES.map((_, index) => ({
    prefectureCode: index + 1,
    zoneId: text(formData.get(`zone-${index + 1}`)),
  }));
  const result = await replaceShippingZonePrefectures(
    accessToken,
    revisionOf(formData),
    assignments,
  );
  switch (result.status) {
    case "saved":
      back("prefectures_saved");
    case "invalid":
    case "not_found":
      back("prefectures_invalid");
    case "stale":
      back("stale");
    case "not_admin":
      redirect(ADMIN_LOGIN_PATH);
  }
}

// 箱のサイズを足す、または、名前と並び順を変える(FR-029)。
export async function submitShippingBoxSize(formData: FormData): Promise<void> {
  const accessToken = await adminAccessToken();
  const result = await saveShippingBoxSize(
    accessToken,
    revisionOf(formData),
    itemInput(formData),
  );
  switch (result.status) {
    case "saved":
    case "invalid":
    case "duplicate":
    case "not_found":
      back(`box_size_${result.status}`);
    case "stale":
      back("stale");
    case "not_admin":
      redirect(ADMIN_LOGIN_PATH);
  }
}

// 箱のサイズを消す(FR-029)。
export async function submitShippingBoxSizeDeletion(
  formData: FormData,
): Promise<void> {
  const accessToken = await adminAccessToken();
  const result = await deleteShippingBoxSize(
    accessToken,
    revisionOf(formData),
    text(formData.get("id")),
  );
  switch (result.status) {
    case "deleted":
    case "in_use":
    case "not_found":
      back(`box_size_${result.status}`);
    case "stale":
      back("stale");
    case "not_admin":
      redirect(ADMIN_LOGIN_PATH);
  }
}

// 1つの箱のサイズの送料を、まとめて置き換える(FR-029)。
// フォームは、額の入力欄を、rate:<発送元の地域の id>:<送り先の地域の id> の名前で送る。
export async function submitShippingRates(formData: FormData): Promise<void> {
  const accessToken = await adminAccessToken();
  const entries: { fromZoneId: string; toZoneId: string; amount: string }[] =
    [];
  for (const [name, value] of formData.entries()) {
    const [kind, fromZoneId, toZoneId] = name.split(":");
    if (kind === "rate" && fromZoneId && toZoneId) {
      entries.push({ fromZoneId, toZoneId, amount: text(value) });
    }
  }
  const result = await replaceShippingRates(
    accessToken,
    revisionOf(formData),
    text(formData.get("boxSizeId")),
    entries,
  );
  switch (result.status) {
    case "saved":
      back("rates_saved");
    case "invalid":
      back("rates_invalid");
    case "not_found":
      back("box_size_not_found");
    case "stale":
      back("stale");
    case "not_admin":
      redirect(ADMIN_LOGIN_PATH);
  }
}

// 画面を読み込んだときの運賃表の版。どのフォームも、隠した入力欄で送る。
function revisionOf(formData: FormData): string {
  return text(formData.get("revision"));
}

function itemInput(formData: FormData) {
  const id = text(formData.get("id"));
  return {
    id: id === "" ? null : id,
    name: text(formData.get("name")),
    sortOrder: text(formData.get("sortOrder")),
  };
}

function back(result: ShippingRatesResult): never {
  redirect(`${SHIPPING_RATES_ADMIN_PATH}?result=${result}`);
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
