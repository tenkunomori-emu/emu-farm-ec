import type { SupabaseClient } from "@supabase/supabase-js";

import {
  domesticPhone,
  isDomesticPhone,
  parsePrefectureCode,
} from "@/lib/japanese-address";
import type { Database } from "@/lib/supabase/database.types";
import { characterLength } from "@/lib/text-length";

// 生産者の公開の情報(Issue #326)。生産者のページの情報(FR-014)、特定商取引法に基づく表記(FR-012)、発送元の都道府県(FR-028)。
// 生産者の表(ENT-005)とは別の、公開する項目だけを持つ表(producer_profiles)に置く(議事録_2026_1209)。
// 読み書きは、その人のログインの状態で行う(AUTH-040)。データベースの行ごとの決まりは、役割が外れていない生産者の行を、だれにでも通し、
// 管理者には、役割が外れた生産者の行も通す(FR-163、FR-196)。書き込みの関数は、今のログインの状態が、役割が外れていない生産者の
// ものであることを確かめ、その生産者の行だけを書く(AUTH-039)。
// 入力の確かめは、ここと、データベースの表の決まり(check)の両方で行う(SYS-017)。長さと形は、2つで同じにする。

type Db = SupabaseClient<Database>;

export type ProducerProfileDeps = {
  createUserClient: (accessToken: string) => Db;
};

// 長さの上限。データベースの決まり(producer_profiles の check)と同じにする。
export const DISPLAY_NAME_MAX_LENGTH = 50;
export const INTRODUCTION_MAX_LENGTH = 2000;
export const SELLER_NAME_MAX_LENGTH = 100;
export const REPRESENTATIVE_NAME_MAX_LENGTH = 50;
export const SELLER_ADDRESS_MAX_LENGTH = 200;
// 引渡時期の日数。注文から30日を超えて発送する商品は売れないため(FR-027)、30日まで。
export const DELIVERY_DAYS_MIN = 1;
export const DELIVERY_DAYS_MAX = 30;

export type SellerType = "individual" | "corporation";

// 特定商取引法に基づく表記(FR-012)。まだ入れていない生産者は null。
export type LegalNotice = {
  sellerType: SellerType;
  sellerName: string;
  // 法人のときの、代表者または通信販売の業務の責任者の氏名。個人のときは null。
  representativeName: string | null;
  address: string;
  phone: string;
  // 注文から何日以内に発送するか。
  deliveryDays: number;
};

export type ProducerProfile = {
  producerId: string;
  displayName: string | null;
  introduction: string | null;
  legalNotice: LegalNotice | null;
  // JIS X 0401 の都道府県の番号。まだ入れていない生産者は null。
  shippingPrefectureCode: number | null;
};

// 生産者の公開の情報を読む。読めないとき(記録にない生産者、役割が外れた生産者を管理者でない人が読むとき)は null を返す。
export async function getProducerProfile(
  deps: ProducerProfileDeps,
  accessToken: string,
  producerId: string,
): Promise<ProducerProfile | null> {
  const { data, error } = await deps
    .createUserClient(accessToken)
    .from("producer_profiles")
    .select(
      "producer_id, display_name, introduction, seller_type, seller_name, representative_name, address, phone, delivery_days, shipping_prefecture_code",
    )
    .eq("producer_id", producerId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    return null;
  }
  return {
    producerId: data.producer_id,
    displayName: data.display_name,
    introduction: data.introduction,
    legalNotice: toLegalNotice(data),
    shippingPrefectureCode: data.shipping_prefecture_code,
  };
}

// 表の行から、表記を作る。表の決まり(producer_profiles_legal_notice_check)で、表記はすべて空か、必要な項目がすべてあるかの
// どちらかのため、個人か法人かがないときは、まだ入れていない(null)とする。
function toLegalNotice(row: {
  seller_type: string | null;
  seller_name: string | null;
  representative_name: string | null;
  address: string | null;
  phone: string | null;
  delivery_days: number | null;
}): LegalNotice | null {
  if (
    (row.seller_type !== "individual" && row.seller_type !== "corporation") ||
    row.seller_name === null ||
    row.address === null ||
    row.phone === null ||
    row.delivery_days === null
  ) {
    return null;
  }
  return {
    sellerType: row.seller_type,
    sellerName: row.seller_name,
    representativeName: row.representative_name,
    address: row.address,
    phone: row.phone,
    deliveryDays: row.delivery_days,
  };
}

// 書き込みの結果。データベースの関数の返す値と同じである。
//   saved: 保存した。
//   invalid: データベースの決まりに合わなかった(Next.js の確かめを通ったあとでは起きない。起きたときは、入力の誤りとして示す)。
//   not_producer: ログインを終えた、役割が外れていない生産者でない。
export type SaveProfileResult = "saved" | "invalid" | "not_producer";

function toSaveResult(value: string): SaveProfileResult {
  if (value === "saved" || value === "invalid" || value === "not_producer") {
    return value;
  }
  throw new Error(`公開の情報の保存の結果が正しくありません: ${value}`);
}

export type LegalNoticeInput = {
  sellerType: string;
  sellerName: string;
  representativeName: string;
  address: string;
  phone: string;
  deliveryDays: string;
};

export type LegalNoticeField = keyof LegalNoticeInput;

export type ProfileInputError =
  | "required"
  | "too_long"
  | "seller_type_invalid"
  | "phone_invalid"
  | "delivery_days_invalid"
  | "prefecture_invalid";

export type Validation<Field extends string, Value> =
  | { ok: true; value: Value }
  | { ok: false; errors: Partial<Record<Field, ProfileInputError>> };

// 表記の入力を確かめ、保存する形に直す(FR-012)。氏名(名称)、住所、電話番号、引渡時期は必須で、法人のときは、代表者または
// 責任者の氏名も必須にする。個人のときは、代表者または責任者の氏名を入れられても捨てる。
export function validateLegalNotice(
  input: LegalNoticeInput,
): Validation<LegalNoticeField, LegalNotice> {
  const errors: Partial<Record<LegalNoticeField, ProfileInputError>> = {};

  const sellerType = input.sellerType;
  if (sellerType === "") {
    errors.sellerType = "required";
  } else if (sellerType !== "individual" && sellerType !== "corporation") {
    errors.sellerType = "seller_type_invalid";
  }

  const sellerName = requiredText(
    input.sellerName,
    SELLER_NAME_MAX_LENGTH,
    "sellerName",
    errors,
  );
  const representativeName =
    sellerType === "corporation"
      ? requiredText(
          input.representativeName,
          REPRESENTATIVE_NAME_MAX_LENGTH,
          "representativeName",
          errors,
        )
      : null;
  const address = requiredText(
    input.address,
    SELLER_ADDRESS_MAX_LENGTH,
    "address",
    errors,
  );

  const phone = domesticPhone(input.phone);
  if (phone === "") {
    errors.phone = "required";
  } else if (!isDomesticPhone(phone)) {
    errors.phone = "phone_invalid";
  }

  // 全角の数字を半角にし、前後の空白を外す。ハイフンは外さない(「-1」を「1」にしないため)。
  const deliveryDaysText = input.deliveryDays.normalize("NFKC").trim();
  const deliveryDays = Number(deliveryDaysText);
  if (deliveryDaysText === "") {
    errors.deliveryDays = "required";
  } else if (
    !/^[0-9]+$/.test(deliveryDaysText) ||
    deliveryDays < DELIVERY_DAYS_MIN ||
    deliveryDays > DELIVERY_DAYS_MAX
  ) {
    errors.deliveryDays = "delivery_days_invalid";
  }

  if (
    Object.keys(errors).length > 0 ||
    (sellerType !== "individual" && sellerType !== "corporation")
  ) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: {
      sellerType,
      sellerName,
      representativeName,
      address,
      phone,
      deliveryDays,
    },
  };
}

export type PageInput = { displayName: string; introduction: string };
export type PageField = keyof PageInput;
export type PageValue = {
  displayName: string | null;
  introduction: string | null;
};

// 生産者のページの情報の入力を確かめる(FR-014)。どちらも、入れなくてよい(空にすると、空で保存する)。
export function validatePage(
  input: PageInput,
): Validation<PageField, PageValue> {
  const errors: Partial<Record<PageField, ProfileInputError>> = {};
  const displayName = input.displayName.trim();
  if (characterLength(displayName) > DISPLAY_NAME_MAX_LENGTH) {
    errors.displayName = "too_long";
  }
  // 紹介文は、改行を残す。前後の空白と改行だけを外す(データベースの決まりの btrim は、空白だけを外すため、改行も外して合わせる)。
  const introduction = input.introduction.replace(/^\s+|\s+$/g, "");
  if (characterLength(introduction) > INTRODUCTION_MAX_LENGTH) {
    errors.introduction = "too_long";
  }
  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: {
      displayName: displayName === "" ? null : displayName,
      introduction: introduction === "" ? null : introduction,
    },
  };
}

export type ShippingOriginInput = { prefectureCode: string };
export type ShippingOriginField = keyof ShippingOriginInput;

// 発送元の都道府県の入力を確かめる(FR-028)。空にはできない。
export function validateShippingOrigin(
  input: ShippingOriginInput,
): Validation<ShippingOriginField, number> {
  if (input.prefectureCode === "") {
    return { ok: false, errors: { prefectureCode: "required" } };
  }
  const code = parsePrefectureCode(input.prefectureCode);
  if (code === null) {
    return { ok: false, errors: { prefectureCode: "prefecture_invalid" } };
  }
  return { ok: true, value: code };
}

function requiredText<Field extends string>(
  value: string,
  maxLength: number,
  field: Field,
  errors: Partial<Record<Field, ProfileInputError>>,
): string {
  const trimmed = value.trim();
  if (trimmed === "") {
    errors[field] = "required";
  } else if (characterLength(trimmed) > maxLength) {
    errors[field] = "too_long";
  }
  return trimmed;
}

// 表記を保存する(FR-012)。
export async function saveLegalNotice(
  deps: ProducerProfileDeps,
  accessToken: string,
  value: LegalNotice,
): Promise<SaveProfileResult> {
  const { data, error } = await deps
    .createUserClient(accessToken)
    .rpc("producer_save_legal_notice", {
      p_seller_type: value.sellerType,
      p_seller_name: value.sellerName,
      p_address: value.address,
      p_phone: value.phone,
      p_delivery_days: value.deliveryDays,
      ...(value.representativeName === null
        ? {}
        : { p_representative_name: value.representativeName }),
    });
  if (error) {
    throw error;
  }
  return toSaveResult(data);
}

// 生産者のページの情報を保存する(FR-014)。空の項目は渡さず、データベースで空にする。
export async function savePage(
  deps: ProducerProfileDeps,
  accessToken: string,
  value: PageValue,
): Promise<SaveProfileResult> {
  const { data, error } = await deps
    .createUserClient(accessToken)
    .rpc("producer_save_page", {
      ...(value.displayName === null
        ? {}
        : { p_display_name: value.displayName }),
      ...(value.introduction === null
        ? {}
        : { p_introduction: value.introduction }),
    });
  if (error) {
    throw error;
  }
  return toSaveResult(data);
}

// 発送元の都道府県を保存する(FR-028)。
export async function saveShippingOrigin(
  deps: ProducerProfileDeps,
  accessToken: string,
  prefectureCode: number,
): Promise<SaveProfileResult> {
  const { data, error } = await deps
    .createUserClient(accessToken)
    .rpc("producer_save_shipping_origin", {
      p_prefecture_code: prefectureCode,
    });
  if (error) {
    throw error;
  }
  return toSaveResult(data);
}
