// 2段階認証の確認のフォーム(SCR-025)の状態。
//   idle: まだ送っていない。
//   verified: 2段階目を終えた。to は移り先である。フォームが、ページを読み込み直して移る(Issue #284)。
//   invalid_code: コードが違う。形の違うコードも含む。
//   locked: コードの間違いが続いたため、30分止めている(基本設計書の AUTH-028)。
//   rate_limited: 同じ送り元からの確認が続いたため、Supabase の認証が止めた。
//   rejected: 人のブラウザからの送信と確かめられなかったため、受け付けなかった(AUTH-042、AUTH-044)。
//   failed: コードは合ったが、同じ時にログインの状態が終わったため(パスワードの再設定など)、ログインを終えられなかった。
export type SecondFactorCodeFormState =
  | { status: "idle" }
  | { status: "verified"; to: string }
  | {
      status:
        "invalid_code" | "locked" | "rate_limited" | "rejected" | "failed";
    };

export const initialSecondFactorCodeFormState: SecondFactorCodeFormState = {
  status: "idle",
};
