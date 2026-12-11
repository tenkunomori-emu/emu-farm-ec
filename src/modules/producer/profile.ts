import type { SupabaseClient } from "@supabase/supabase-js";

import {
  digitsOnly,
  domesticPhone,
  isDomesticPhone,
  parsePrefectureCode,
  PREFECTURES,
} from "@/lib/japanese-address";
import type { Database } from "@/lib/supabase/database.types";
import { characterLength } from "@/lib/text-length";
import type { ProducerIdentity, StripeGateway } from "@/modules/stripe";

// 生産者の公開の情報(Issue #326)。生産者のページの情報(FR-014)、特定商取引法に基づく表記(FR-012)、発送元の都道府県(FR-028)、
// ヤマト運輸との掛売り契約の有無(FR-286。Issue #342)。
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
// 住所の長さの上限は、送り先の住所(ENT-002)と同じにする。
export const SELLER_ADDRESS_LINE_MAX_LENGTH = 100;
export const SELLER_BUILDING_MAX_LENGTH = 100;

export type SellerType = "individual" | "corporation";

// 特定商取引法に基づく表記(FR-012)。まだ入れていない生産者は null。
export type LegalNotice = {
  sellerType: SellerType;
  sellerName: string;
  // 法人のときの、代表者または通信販売の業務の責任者の氏名。個人のときは null。
  representativeName: string | null;
  // 数字7桁。
  postalCode: string;
  // JIS X 0401 の都道府県の番号。
  prefectureCode: number;
  // 市区町村と番地。
  addressLine: string;
  // 建物名など。ないときは null。
  building: string | null;
  phone: string;
};

export type ProducerProfile = {
  producerId: string;
  displayName: string | null;
  introduction: string | null;
  legalNotice: LegalNotice | null;
  // JIS X 0401 の都道府県の番号。まだ入れていない生産者は null。
  shippingPrefectureCode: number | null;
  // ヤマト運輸と掛売り契約を結んでいるか(FR-286)。まだ答えていない生産者は null。
  // 地域別の送料を求めるために使い(FR-285)、購入者が見るページには示さない(議事録_2026_1211)。
  yamatoCreditContract: boolean | null;
};

// 生産者の公開の情報を読む。読めないとき(記録にない生産者、役割が外れた生産者を管理者でない人が読むとき)は null を返す。
export async function getProducerProfile(
  deps: ProducerProfileDeps,
  accessToken: string,
  producerId: string,
): Promise<ProducerProfile | null> {
  return readProducerProfile(deps.createUserClient(accessToken), producerId);
}

export type PublicProducerProfileDeps = {
  createPublicClient: () => Db;
};

// 生産者の公開の情報を、ログインしていない人の立場で読む(生産者のページ SCR-010、表記のページ SCR-011)。
// 役割が外れた生産者と、記録にない生産者は、行ごとの決まりで読めないため、null を返す(FR-163)。
// 生産者の id の形でない値は、データベースに渡さずに null を返す(データベースが形の誤りを返すため)。
export async function getPublicProducerProfile(
  deps: PublicProducerProfileDeps,
  producerId: string,
): Promise<ProducerProfile | null> {
  if (!UUID_PATTERN.test(producerId)) {
    return null;
  }
  return readProducerProfile(deps.createPublicClient(), producerId);
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function readProducerProfile(
  db: Db,
  producerId: string,
): Promise<ProducerProfile | null> {
  const { data, error } = await db
    .from("producer_profiles")
    .select(
      "producer_id, display_name, introduction, seller_type, seller_name, representative_name, postal_code, prefecture_code, address_line, building, phone, shipping_prefecture_code, yamato_credit_contract",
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
    yamatoCreditContract: data.yamato_credit_contract,
  };
}

// 表の行から、表記を作る。表の決まり(producer_profiles_legal_notice_check)で、表記はすべて空か、必要な項目がすべてあるかの
// どちらかのため、個人か法人かがないときは、まだ入れていない(null)とする。
function toLegalNotice(row: {
  seller_type: string | null;
  seller_name: string | null;
  representative_name: string | null;
  postal_code: string | null;
  prefecture_code: number | null;
  address_line: string | null;
  building: string | null;
  phone: string | null;
}): LegalNotice | null {
  if (
    (row.seller_type !== "individual" && row.seller_type !== "corporation") ||
    row.seller_name === null ||
    row.postal_code === null ||
    row.prefecture_code === null ||
    row.address_line === null ||
    row.phone === null
  ) {
    return null;
  }
  return {
    sellerType: row.seller_type,
    sellerName: row.seller_name,
    representativeName: row.representative_name,
    postalCode: row.postal_code,
    prefectureCode: row.prefecture_code,
    addressLine: row.address_line,
    building: row.building,
    phone: row.phone,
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
  postalCode: string;
  prefectureCode: string;
  addressLine: string;
  building: string;
  phone: string;
};

export type LegalNoticeField = keyof LegalNoticeInput;

export type ProfileInputError =
  | "required"
  | "too_long"
  | "seller_type_invalid"
  | "postal_code_invalid"
  | "phone_invalid"
  | "prefecture_invalid"
  | "choice_required";

export type Validation<Field extends string, Value> =
  | { ok: true; value: Value }
  | { ok: false; errors: Partial<Record<Field, ProfileInputError>> };

// 表記の入力を確かめ、保存する形に直す(FR-012)。氏名(名称)、郵便番号、都道府県、市区町村と番地、電話番号は必須で、
// 法人のときは、代表者または責任者の氏名も必須にする。個人のときは、代表者または責任者の氏名を入れられても捨てる。
// 郵便番号と電話番号は、全角の数字を半角にし、ハイフンと空白を外す(送り先の住所と同じ)。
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

  const postalCode = digitsOnly(input.postalCode);
  if (postalCode === "") {
    errors.postalCode = "required";
  } else if (!/^[0-9]{7}$/.test(postalCode)) {
    errors.postalCode = "postal_code_invalid";
  }

  const prefectureCode = parsePrefectureCode(input.prefectureCode);
  if (input.prefectureCode === "") {
    errors.prefectureCode = "required";
  } else if (prefectureCode === null) {
    errors.prefectureCode = "prefecture_invalid";
  }

  const addressLine = requiredText(
    input.addressLine,
    SELLER_ADDRESS_LINE_MAX_LENGTH,
    "addressLine",
    errors,
  );

  const building = input.building.trim();
  if (characterLength(building) > SELLER_BUILDING_MAX_LENGTH) {
    errors.building = "too_long";
  }

  const phone = domesticPhone(input.phone);
  if (phone === "") {
    errors.phone = "required";
  } else if (!isDomesticPhone(phone)) {
    errors.phone = "phone_invalid";
  }

  // sellerType と prefectureCode が正しくないときは、errors に入っている。型を絞るために、並べて確かめる。
  if (
    Object.keys(errors).length > 0 ||
    (sellerType !== "individual" && sellerType !== "corporation") ||
    prefectureCode === null
  ) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: {
      sellerType,
      sellerName,
      representativeName,
      postalCode,
      prefectureCode,
      addressLine,
      building: building === "" ? null : building,
      phone,
    },
  };
}

// まだ表記を保存していない生産者の、入力欄の最初の値(FR-282)。生産者が Stripe に登録した情報(IF-110)から作る。
// 入力欄に入れるだけで、保存も公開もしない。生産者が確かめて「保存する」を押したときに、validateLegalNotice を通して保存する。
// Stripe の値を、入力欄の形に直す。都道府県は名前から番号に、郵便番号は半角の数字に、電話番号は0で始まる国内の形にする。
// 市区町村と番地には、Stripe の市区町村、町名、番地をつないで入れる。直せない値と、Stripe にない項目は、空にする。
export function legalNoticeDefaults(
  identity: ProducerIdentity,
): LegalNoticeInput {
  const { address } = identity;
  const prefectureIndex = PREFECTURES.findIndex(
    (name) => name === address.state,
  );
  const postalCode = address.postalCode ? digitsOnly(address.postalCode) : "";
  const phone = identity.phone ? domesticPhone(identity.phone) : "";
  return {
    sellerType:
      identity.entityType === "individual"
        ? "individual"
        : identity.entityType === "company"
          ? "corporation"
          : "",
    sellerName: identity.name ?? "",
    representativeName: identity.representativeName ?? "",
    postalCode: /^[0-9]{7}$/.test(postalCode) ? postalCode : "",
    prefectureCode: prefectureIndex >= 0 ? String(prefectureIndex + 1) : "",
    addressLine: [address.city, address.town, address.line1]
      .filter((part) => part !== null)
      .join(""),
    building: address.line2 ?? "",
    phone: isDomesticPhone(phone) ? phone : "",
  };
}

export const EMPTY_LEGAL_NOTICE_INPUT: LegalNoticeInput = {
  sellerType: "",
  sellerName: "",
  representativeName: "",
  postalCode: "",
  prefectureCode: "",
  addressLine: "",
  building: "",
  phone: "",
};

export type LegalNoticeDefaultsDeps = {
  createStripeGateway: () => Pick<StripeGateway, "readProducerIdentity">;
};

// 生産者の Stripe のアカウントから、表記の入力欄の最初の値を読む(FR-282)。Stripe のアカウントがまだない生産者と、
// Stripe から読めなかったとき(Stripe の誤り、鍵の置き間違い)は、空の入力欄の値を返す。画面を開けることを、Stripe より優先する。
export async function readLegalNoticeDefaults(
  deps: LegalNoticeDefaultsDeps,
  stripeAccountId: string | null,
): Promise<LegalNoticeInput> {
  if (stripeAccountId === null) {
    return EMPTY_LEGAL_NOTICE_INPUT;
  }
  try {
    return legalNoticeDefaults(
      await deps.createStripeGateway().readProducerIdentity(stripeAccountId),
    );
  } catch (error) {
    console.error("Stripe に登録した情報を読めませんでした", error);
    return EMPTY_LEGAL_NOTICE_INPUT;
  }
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

export type YamatoCreditContractInput = { hasContract: string };
export type YamatoCreditContractField = keyof YamatoCreditContractInput;

// 掛売り契約の有無の入力を確かめる(FR-286)。「結んでいる」(yes)か「結んでいない」(no)のどちらかを選ぶ。
// 答えたあとは、答えていない状態に戻せないため(ENT-005)、選ばずに送ったときは誤りにする。
export function validateYamatoCreditContract(
  input: YamatoCreditContractInput,
): Validation<YamatoCreditContractField, boolean> {
  if (input.hasContract === "yes") {
    return { ok: true, value: true };
  }
  if (input.hasContract === "no") {
    return { ok: true, value: false };
  }
  return { ok: false, errors: { hasContract: "choice_required" } };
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
      p_postal_code: value.postalCode,
      p_prefecture_code: value.prefectureCode,
      p_address_line: value.addressLine,
      p_phone: value.phone,
      ...(value.representativeName === null
        ? {}
        : { p_representative_name: value.representativeName }),
      ...(value.building === null ? {} : { p_building: value.building }),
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

// 掛売り契約の有無を保存する(FR-286)。
export async function saveYamatoCreditContract(
  deps: ProducerProfileDeps,
  accessToken: string,
  hasContract: boolean,
): Promise<SaveProfileResult> {
  const { data, error } = await deps
    .createUserClient(accessToken)
    .rpc("producer_save_yamato_credit_contract", {
      p_has_contract: hasContract,
    });
  if (error) {
    throw error;
  }
  return toSaveResult(data);
}
