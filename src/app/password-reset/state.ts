// パスワードの再設定の申し込みのフォーム(SCR-026)の状態。
//   idle: まだ送っていない。
//   invalid: メールアドレスの形が正しくない。
//   accepted: 受け付けた。メールアドレスが登録されていても、いなくても、この状態になる(FR-152)。
//   rejected: 人のブラウザからの送信と確かめられなかったため、受け付けなかった(AUTH-042、AUTH-044)。
// email は、入れられたメールアドレスである。画面のスクリプトが動く前に送られて、ページ全体が作り直されたときも、
// 入れたメールアドレスを、入力欄に戻すために返す。
export type PasswordResetRequestFormState =
  | { status: "idle" }
  | { status: "invalid" | "rejected"; email: string }
  | { status: "accepted" };

export const initialPasswordResetRequestFormState: PasswordResetRequestFormState =
  { status: "idle" };
