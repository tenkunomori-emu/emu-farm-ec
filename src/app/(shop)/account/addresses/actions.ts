"use server";

import { redirect } from "next/navigation";

import {
  addMemberAddress,
  deleteMemberAddress,
  LOGIN_PATH,
  type MemberAddressInput,
  type MemberAddressResult,
  setDefaultMemberAddress,
  updateMemberAddress,
  validateMemberAddress,
} from "@/modules/account";

import { memberAccessToken } from "./access-token";
import {
  ADDRESSES_PATH,
  type AddressFormState,
  type AddressResult,
} from "./state";

// 送り先の住所(SCR-030)の入口。入力を確かめ、モジュールを呼ぶだけにする(SYS-050)。
// 状態を変える操作は、GET では受けず、送り元を確かめる Server Actions で受ける(AUTH-002)。
// ログインを終えた会員かは、求めのたびに確かめ(AUTH-030)、データベースの行ごとの決まりでも守る(SYS-018)。

// 保存(addressId がないとき)と更新(あるとき)。
export async function saveAddress(
  addressId: string | null,
  _previous: AddressFormState,
  formData: FormData,
): Promise<AddressFormState> {
  const input: MemberAddressInput = {
    recipientName: text(formData.get("recipientName")),
    postalCode: text(formData.get("postalCode")),
    prefectureCode: text(formData.get("prefectureCode")),
    addressLine: text(formData.get("addressLine")),
    building: text(formData.get("building")),
    phone: text(formData.get("phone")),
    makeDefault: formData.get("makeDefault") === "on",
  };
  const accessToken = await memberAccessToken(
    addressId ? `${ADDRESSES_PATH}/${addressId}` : `${ADDRESSES_PATH}/new`,
  );

  const validation = validateMemberAddress(input);
  if (!validation.ok) {
    return { status: "invalid", errors: validation.errors, input };
  }
  const result = addressId
    ? await updateMemberAddress(accessToken, addressId, validation.value)
    : await addMemberAddress(accessToken, validation.value);
  if (result.status === "limit_reached" || result.status === "not_found") {
    return { status: result.status, input };
  }
  finish(result, addressId ? "updated" : "added");
}

export async function setDefaultAddress(formData: FormData): Promise<void> {
  const accessToken = await memberAccessToken(ADDRESSES_PATH);
  finish(
    await setDefaultMemberAddress(accessToken, text(formData.get("addressId"))),
    "default_set",
  );
}

export async function deleteAddress(formData: FormData): Promise<void> {
  const accessToken = await memberAccessToken(ADDRESSES_PATH);
  finish(
    await deleteMemberAddress(accessToken, text(formData.get("addressId"))),
    "deleted",
  );
}

// 一覧へ戻り、結果を示す。limit_reached は、保存のときだけ起き、フォームで示す。
function finish(result: MemberAddressResult, saved: AddressResult): never {
  switch (result.status) {
    case "saved":
      redirect(`${ADDRESSES_PATH}?result=${saved}`);
    case "not_found":
    case "limit_reached":
      redirect(`${ADDRESSES_PATH}?result=not_found`);
    case "not_signed_in":
      redirect(`${LOGIN_PATH}?next=${encodeURIComponent(ADDRESSES_PATH)}`);
  }
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
