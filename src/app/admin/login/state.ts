// 管理者のログインのフォーム(SCR-044)の状態。ログインできたときは、移り先(2段階認証の確認)を返す。
// 状態の意味は、会員のログインのフォーム(src/app/(shop)/login/state.ts)と同じである。
//   failed: メールアドレスかパスワードが違う。または、管理者でないアカウント、外されたスタッフである。
//           どちらも同じ表示にする(基本設計書の AUTH-012)。
// email は、入れられたメールアドレスである。パスワードは返さない。
export type AdminLoginFormState =
  | { status: "idle" }
  | { status: "logged_in"; to: string }
  | {
      status: "invalid" | "failed" | "rate_limited" | "locked" | "rejected";
      email: string;
    };

export const initialAdminLoginFormState: AdminLoginFormState = {
  status: "idle",
};
