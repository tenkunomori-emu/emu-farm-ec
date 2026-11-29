import type { RegistrationApplicationError } from "@/modules/account";

// 会員の登録の申し込みのフォーム(SCR-022)の状態。
//   idle: まだ送っていない。
//   invalid: 入力に誤りがある。errors に、誤りの種類が入る。
//   accepted: 受け付けた。申し込まれたメールアドレスが、新しいものでも、会員のものでも、この状態になる(FR-142)。
export type SignupFormState =
  | { status: "idle" }
  | { status: "invalid"; errors: RegistrationApplicationError[] }
  | { status: "accepted" };

export const initialSignupFormState: SignupFormState = { status: "idle" };
