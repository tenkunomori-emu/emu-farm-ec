// ログインのフォーム(SCR-024)の状態。
//   idle: まだ送っていない。
//   logged_in: ログインできた。to は移り先である。フォームが、ページを読み込み直して移る(Issue #284)。
//   invalid: メールアドレスかパスワードが空である。
//   failed: メールアドレスかパスワードが違う。または、ログインを受け付けないアカウントである。
//           どちらも同じ表示にする(基本設計書の AUTH-012)。
//   rate_limited: 同じ送り元からのログインが続いたため、Supabase の認証が止めた。
//   locked: そのメールアドレスで、パスワードの間違いが続いたため、30分止めている(AUTH-026)。
//   rejected: 人のブラウザからの送信と確かめられなかったため、受け付けなかった(AUTH-042、AUTH-044)。
// email は、入れられたメールアドレスである。画面のスクリプトが動く前に送られて、ページ全体が作り直されたときも、
// 入れたメールアドレスを、入力欄に戻すために返す。パスワードは返さない。
export type LoginFormState =
  | { status: "idle" }
  | { status: "logged_in"; to: string }
  | {
      status: "invalid" | "failed" | "rate_limited" | "locked" | "rejected";
      email: string;
    };

export const initialLoginFormState: LoginFormState = { status: "idle" };
