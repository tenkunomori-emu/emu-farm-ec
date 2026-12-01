import type { RegistrationApplicationError } from "@/modules/account";

// 会員の登録の申し込みのフォーム(SCR-022)の状態。
//   idle: まだ送っていない。
//   invalid: 入力に誤りがある。errors に、誤りの種類が入る。
//   accepted: 受け付けた。申し込まれたメールアドレスが、新しいものでも、会員のものでも、この状態になる(FR-142)。
//   rejected: 人のブラウザからの送信と確かめられなかったため、受け付けなかった(AUTH-042、AUTH-044)。
//             入力の中身によらないため、会員のメールアドレスかどうかは分からない。
// input は、入れられたメールアドレスと、同意のチェックである。画面のスクリプトが動く前に送られて、ページ全体が
// 作り直されたときも、入れた値を、入力欄に戻すために返す。パスワードは返さない。
export type SignupFormInput = { email: string; agreedToTerms: boolean };

export type SignupFormState =
  | { status: "idle" }
  | {
      status: "invalid";
      errors: RegistrationApplicationError[];
      input: SignupFormInput;
    }
  | { status: "accepted" }
  | { status: "rejected"; input: SignupFormInput };

export const initialSignupFormState: SignupFormState = { status: "idle" };
