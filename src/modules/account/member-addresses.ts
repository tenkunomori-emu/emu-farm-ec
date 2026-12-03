import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

// 送り先の住所(FR-153、FR-154、ENT-002)。
// ログインした会員のトークンのクライアントで読み書きし、データベースの行ごとの決まりでも守る(SYS-018)。
// 作りの決定は、Issue #262 の「補足」にある。

export type MemberAddressDeps = {
  createUserClient: (accessToken: string) => SupabaseClient<Database>;
};

// JIS X 0401 の都道府県の番号の順。番号は、配列の位置に1を足したものである。
export const PREFECTURES = [
  "北海道",
  "青森県",
  "岩手県",
  "宮城県",
  "秋田県",
  "山形県",
  "福島県",
  "茨城県",
  "栃木県",
  "群馬県",
  "埼玉県",
  "千葉県",
  "東京都",
  "神奈川県",
  "新潟県",
  "富山県",
  "石川県",
  "福井県",
  "山梨県",
  "長野県",
  "岐阜県",
  "静岡県",
  "愛知県",
  "三重県",
  "滋賀県",
  "京都府",
  "大阪府",
  "兵庫県",
  "奈良県",
  "和歌山県",
  "鳥取県",
  "島根県",
  "岡山県",
  "広島県",
  "山口県",
  "徳島県",
  "香川県",
  "愛媛県",
  "高知県",
  "福岡県",
  "佐賀県",
  "長崎県",
  "熊本県",
  "大分県",
  "宮崎県",
  "鹿児島県",
  "沖縄県",
] as const;

// 長さの上限。データベースの決まり(member_addresses の check)と同じにする(SYS-017)。
export const RECIPIENT_NAME_MAX_LENGTH = 50;
export const ADDRESS_LINE_MAX_LENGTH = 100;
export const BUILDING_MAX_LENGTH = 100;

// 保存できる数(議事録_2026_1203)。データベースのトリガーと同じにする。
export const MEMBER_ADDRESS_LIMIT = 20;

export type MemberAddress = {
  id: string;
  recipientName: string;
  postalCode: string;
  prefectureCode: number;
  addressLine: string;
  building: string | null;
  phone: string;
  isDefault: boolean;
};

// フォームから受け取った値。どれも、入れられたままの文字である。
export type MemberAddressInput = {
  recipientName: string;
  postalCode: string;
  prefectureCode: string;
  addressLine: string;
  building: string;
  phone: string;
  makeDefault: boolean;
};

// 確かめて、保存する形に直した値。
export type MemberAddressValue = Omit<MemberAddress, "id" | "isDefault"> & {
  makeDefault: boolean;
};

export type MemberAddressField =
  | "recipientName"
  | "postalCode"
  | "prefectureCode"
  | "addressLine"
  | "building"
  | "phone";

export type MemberAddressError =
  | "required"
  | "too_long"
  | "postal_code_invalid"
  | "prefecture_invalid"
  | "phone_invalid";

export type MemberAddressValidation =
  | { ok: true; value: MemberAddressValue }
  | {
      ok: false;
      errors: Partial<Record<MemberAddressField, MemberAddressError>>;
    };

// 入力を確かめ、保存する形に直す(SYS-017)。
// 郵便番号と電話番号は、全角の数字を半角にし、ハイフンと空白を外す。
// 電話番号は、国番号付きの形(+81)で入れられたときも、国内の形(0で始まる)に直す。
// 郵便番号と都道府県が合っているかは確かめない(郵便番号の一覧を持たないため)。
export function validateMemberAddress(
  input: MemberAddressInput,
): MemberAddressValidation {
  const errors: Partial<Record<MemberAddressField, MemberAddressError>> = {};

  const recipientName = input.recipientName.trim();
  if (recipientName === "") {
    errors.recipientName = "required";
  } else if (recipientName.length > RECIPIENT_NAME_MAX_LENGTH) {
    errors.recipientName = "too_long";
  }

  const postalCode = digitsOnly(input.postalCode);
  if (postalCode === "") {
    errors.postalCode = "required";
  } else if (!/^[0-9]{7}$/.test(postalCode)) {
    errors.postalCode = "postal_code_invalid";
  }

  const prefectureCode = Number(input.prefectureCode);
  if (input.prefectureCode === "") {
    errors.prefectureCode = "required";
  } else if (
    !Number.isInteger(prefectureCode) ||
    prefectureCode < 1 ||
    prefectureCode > PREFECTURES.length
  ) {
    errors.prefectureCode = "prefecture_invalid";
  }

  const addressLine = input.addressLine.trim();
  if (addressLine === "") {
    errors.addressLine = "required";
  } else if (addressLine.length > ADDRESS_LINE_MAX_LENGTH) {
    errors.addressLine = "too_long";
  }

  const building = input.building.trim();
  if (building.length > BUILDING_MAX_LENGTH) {
    errors.building = "too_long";
  }

  const phone = domesticPhone(digitsOnly(input.phone));
  if (phone === "") {
    errors.phone = "required";
  } else if (!/^0[0-9]{9,10}$/.test(phone)) {
    errors.phone = "phone_invalid";
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: {
      recipientName,
      postalCode,
      prefectureCode,
      addressLine,
      building: building === "" ? null : building,
      phone,
      makeDefault: input.makeDefault,
    },
  };
}

// 全角の数字と記号を半角にし(NFKC)、ハイフンの仲間と空白を外す。
function digitsOnly(value: string): string {
  return value.normalize("NFKC").replace(/[\s\-‐‑‒–—―−ー]/g, "");
}

// 国番号付きの日本の電話番号(+81 と、続く (0) か 0 があれば、それも)を、0 に直す。
// ブラウザの自動入力やスマートフォンの連絡先から写すと、この形で入ることがあるため。
function domesticPhone(value: string): string {
  const match = /^\+81(?:\(0\)|0)?([0-9]+)$/.exec(value);
  return match ? `0${match[1]}` : value;
}

// 送り先の住所の一覧。いつもの送り先を先頭にし、残りは保存した順にする。
// ログインを終えた会員でないときは、null を返す。
export async function listMemberAddresses(
  deps: MemberAddressDeps,
  accessToken: string,
): Promise<MemberAddress[] | null> {
  const { data, error, status } = await deps
    .createUserClient(accessToken)
    .from("member_addresses")
    .select(
      "id, recipient_name, postal_code, prefecture_code, address_line, building, phone, is_default",
    )
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (error) {
    if (status === 401) {
      return null;
    }
    throw error;
  }
  return data.map((row) => ({
    id: row.id,
    recipientName: row.recipient_name,
    postalCode: row.postal_code,
    prefectureCode: row.prefecture_code,
    addressLine: row.address_line,
    building: row.building,
    phone: row.phone,
    isDefault: row.is_default,
  }));
}

// 書き込みの結果。
//   saved: 保存した(消したときも、いつもの送り先にしたときも)。
//   limit_reached: 20件あるため、保存しなかった。
//   not_found: この会員の住所にない(ほかの画面で消された)。
//   not_signed_in: ログインを終えた会員でない。
export type MemberAddressResult =
  | { status: "saved"; addressId: string }
  | { status: "limit_reached" | "not_found" | "not_signed_in" };

export async function addMemberAddress(
  deps: MemberAddressDeps,
  accessToken: string,
  value: MemberAddressValue,
): Promise<MemberAddressResult> {
  const response = await deps
    .createUserClient(accessToken)
    .rpc("member_add_address", {
      p_recipient_name: value.recipientName,
      p_postal_code: value.postalCode,
      p_prefecture_code: value.prefectureCode,
      p_address_line: value.addressLine,
      p_phone: value.phone,
      p_make_default: value.makeDefault,
      ...(value.building === null ? {} : { p_building: value.building }),
    });
  return toResult(response);
}

// いつもの送り先にするかは、value.makeDefault のとおりにする。この住所がいつもの送り先で、
// makeDefault が false のときは、いつもの送り先なしになる(画面のチェックを外したとき)。
export async function updateMemberAddress(
  deps: MemberAddressDeps,
  accessToken: string,
  addressId: string,
  value: MemberAddressValue,
): Promise<MemberAddressResult> {
  const response = await deps
    .createUserClient(accessToken)
    .rpc("member_update_address", {
      p_address_id: addressId,
      p_recipient_name: value.recipientName,
      p_postal_code: value.postalCode,
      p_prefecture_code: value.prefectureCode,
      p_address_line: value.addressLine,
      p_phone: value.phone,
      p_make_default: value.makeDefault,
      ...(value.building === null ? {} : { p_building: value.building }),
    });
  return toResult(response);
}

export async function setDefaultMemberAddress(
  deps: MemberAddressDeps,
  accessToken: string,
  addressId: string,
): Promise<MemberAddressResult> {
  const response = await deps
    .createUserClient(accessToken)
    .rpc("member_set_default_address", { p_address_id: addressId });
  return toResult(response);
}

// いつもの送り先を消したときは、いつもの送り先なしになり、ほかの住所を自動で選ばない(議事録_2026_1203)。
export async function deleteMemberAddress(
  deps: MemberAddressDeps,
  accessToken: string,
  addressId: string,
): Promise<MemberAddressResult> {
  const response = await deps
    .createUserClient(accessToken)
    .rpc("member_delete_address", { p_address_id: addressId });
  return toResult(response);
}

type AddressResultRow =
  Database["public"]["CompositeTypes"]["member_address_result"];

function toResult(response: {
  data: AddressResultRow | null;
  error: unknown;
  status: number;
}): MemberAddressResult {
  if (response.error) {
    // 401: アクセストークンの署名か期限が正しくない。
    if (response.status === 401) {
      return { status: "not_signed_in" };
    }
    throw response.error;
  }
  const row = response.data;
  if (row?.status === "saved" && row.address_id) {
    return { status: "saved", addressId: row.address_id };
  }
  if (
    row?.status === "limit_reached" ||
    row?.status === "not_found" ||
    row?.status === "not_signed_in"
  ) {
    return { status: row.status };
  }
  throw new Error(`送り先の住所の書き込みの結果が分かりません: ${row?.status}`);
}
