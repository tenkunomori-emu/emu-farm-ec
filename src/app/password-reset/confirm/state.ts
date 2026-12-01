import type { PasswordError } from "@/modules/account";

// 新しいパスワードを決めるフォーム(SCR-027)の状態。
//   idle: まだ送っていない。
//   invalid: パスワードの長さが決まりに合わない。
//   reset: 再設定した。loginPath は、再設定した人の入口(会員のログインか、管理者のログイン)である。
//   used、expired、not_found: リンクを使えなかった(使った、期限を過ぎた、ない)。パスワードは変えていない。
export type NewPasswordFormState =
  | { status: "idle" }
  | { status: "invalid"; error: PasswordError }
  | { status: "reset"; loginPath: string }
  | { status: "used" | "expired" | "not_found" };

export const initialNewPasswordFormState: NewPasswordFormState = {
  status: "idle",
};
