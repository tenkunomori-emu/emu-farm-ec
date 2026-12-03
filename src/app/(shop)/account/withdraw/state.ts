// 退会のフォーム(SCR-031)の状態。退会できたときは、完了のページへ移るため、状態は返さない。
//   idle: まだ送っていない。
//   invalid: パスワードが空である。
//   failed: パスワードが違う。
//   locked: パスワードの間違いが続いたため、止めている(AUTH-026)。
//   rate_limited: 同じ送り元からの求めが続いたため、Supabase の認証が止めた。
//   not_allowed: 退会できない(生産者の役割を持つ会員の条件。FR-159)。
// パスワードは返さない。
export type WithdrawalFormState = {
  status:
    "idle" | "invalid" | "failed" | "locked" | "rate_limited" | "not_allowed";
};

export const initialWithdrawalFormState: WithdrawalFormState = {
  status: "idle",
};

export const WITHDRAWAL_PATH = "/account/withdraw";
export const WITHDRAWAL_DONE_PATH = "/account/withdraw/done";
