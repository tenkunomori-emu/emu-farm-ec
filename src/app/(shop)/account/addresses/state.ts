import type {
  MemberAddressError,
  MemberAddressField,
  MemberAddressInput,
} from "@/modules/account";

// 送り先の住所のフォーム(SCR-030)の状態。
//   idle: まだ送っていない。
//   invalid: 入力に誤りがある。errors に、項目ごとの誤りが入る。
//   limit_reached: 20件あるため、保存しなかった。
//   not_found: 更新しようとした住所が、ほかの画面で消されていた。
// input は、入れられた値である。誤りを返したときも、入れた値を入力欄に戻すために返す。
// 保存できたときは、一覧へ移るため、状態は返さない。
export type AddressFormState =
  | { status: "idle" }
  | {
      status: "invalid";
      errors: Partial<Record<MemberAddressField, MemberAddressError>>;
      input: MemberAddressInput;
    }
  | { status: "limit_reached" | "not_found"; input: MemberAddressInput };

export const initialAddressFormState: AddressFormState = { status: "idle" };

// 一覧に戻ったときに示す結果(?result=)。
export const ADDRESS_RESULTS = {
  added: "送り先を保存しました。",
  updated: "送り先を更新しました。",
  default_set: "いつもの送り先にしました。",
  deleted: "送り先を消しました。",
  not_found:
    "この送り先は見つかりません。ほかの画面で消された可能性があります。",
} as const;

export type AddressResult = keyof typeof ADDRESS_RESULTS;

export const ADDRESSES_PATH = "/account/addresses";
