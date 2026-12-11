import type {
  LegalNoticeField,
  LegalNoticeInput,
  PageField,
  PageInput,
  ProfileInputError,
  ShippingOriginField,
  ShippingOriginInput,
  YamatoCreditContractField,
  YamatoCreditContractInput,
} from "@/modules/producer";

// 生産者の情報の画面(SCR-039)のフォームの状態。表記、生産者のページの情報、発送元の都道府県、掛売り契約の有無の4つのフォームで使う。
//   idle: まだ送っていない。
//   invalid: 入力に誤りがある。errors に、項目ごとの誤りが入る。
// input は、入れられた値である。誤りを返したときも、入れた値を入力欄に戻すために返す。
// 保存できたときは、同じページへ移り直して結果を示すため、状態は返さない。
export type ProfileFormState<Field extends string, Input> =
  | { status: "idle" }
  | {
      status: "invalid";
      errors: Partial<Record<Field, ProfileInputError>>;
      input: Input;
    };

export type LegalNoticeFormState = ProfileFormState<
  LegalNoticeField,
  LegalNoticeInput
>;
export type PageFormState = ProfileFormState<PageField, PageInput>;
export type ShippingOriginFormState = ProfileFormState<
  ShippingOriginField,
  ShippingOriginInput
>;
export type YamatoCreditContractFormState = ProfileFormState<
  YamatoCreditContractField,
  YamatoCreditContractInput
>;

export const initialProfileFormState = { status: "idle" } as const;

// 保存したあとに示す結果(?result=)。
export const PROFILE_RESULTS = {
  legal_notice_saved: "特定商取引法に基づく表記を保存しました。",
  page_saved: "生産者のページの情報を保存しました。",
  shipping_origin_saved: "発送元の都道府県を保存しました。",
  yamato_credit_contract_saved:
    "ヤマト運輸との掛売り契約の有無を保存しました。",
} as const;

export type ProfileResult = keyof typeof PROFILE_RESULTS;

export const PROFILE_PATH = "/producer/profile";

// 入力の誤りの文。4つのフォームで同じにする。
export function profileErrorMessage(error: ProfileInputError): string {
  switch (error) {
    case "required":
      return "入力してください。";
    case "too_long":
      return "長すぎます。短くしてください。";
    case "seller_type_invalid":
      return "個人か法人かを選んでください。";
    case "phone_invalid":
      return "電話番号は、0で始まる10桁か11桁の数字で入れてください。";
    case "postal_code_invalid":
      return "郵便番号は、7桁の数字で入れてください。";
    case "prefecture_invalid":
      return "都道府県を選んでください。";
    case "choice_required":
      return "どちらかを選んでください。";
  }
}
