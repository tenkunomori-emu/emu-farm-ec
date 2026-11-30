import type { RegistrationConfirmation } from "@/modules/account";

// 登録の確認のページ(SCR-023)の状態。
//   idle: 「登録を完了する」を、まだ押していない。
//   そのほか: 押した結果(confirmed、already_confirmed、expired、not_found)。
export type ConfirmFormState = { status: "idle" | RegistrationConfirmation };

export const initialConfirmFormState: ConfirmFormState = { status: "idle" };
