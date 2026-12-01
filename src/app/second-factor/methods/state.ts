// 2段階認証の手段(SCR-028)の、最初の登録のフォームの状態(基本設計書の AUTH-022、AUTH-023、FR-247)。
// 意味が同じ状態は、2段階認証の確認(src/app/second-factor/state.ts)と同じ名前にする。
//   link_unusable: リンクが使えない(期限を過ぎた、使った、新しいリンクで使えなくなった、別のアカウントのもの)。
//   not_pending: この画面のログインの途中がない(ログアウトした、1時間を過ぎた)。

// リンクを開いた画面で、パスワードを確かめるフォームの状態。パスワードが合ったときは、同じページを開き直す。
// email は、入れられたメールアドレスである。パスワードは返さない。
export type EnrollmentLoginFormState =
  | { status: "idle" }
  | {
      status:
        | "invalid"
        | "failed"
        | "rate_limited"
        | "locked"
        | "rejected"
        | "link_unusable";
      email: string;
    };

export const initialEnrollmentLoginFormState: EnrollmentLoginFormState = {
  status: "idle",
};

// 登録を始めるボタンの状態。started のときは、QR コードと、手で入れる文字を示す(SCR-004)。
export type EnrollmentStartFormState =
  | { status: "idle" }
  | { status: "started"; factorId: string; qrCode: string; secret: string }
  | {
      status:
        | "locked"
        | "rate_limited"
        | "rejected"
        | "not_pending"
        | "link_unusable";
    };

export const initialEnrollmentStartFormState: EnrollmentStartFormState = {
  status: "idle",
};

// 認証アプリのコードで、登録を終えるフォームの状態。終えたときは、移り先へ移るため、状態は返さない。
//   failed: コードは合ったが、同じ時にログインの状態が終わったため(パスワードの再設定など)、ログインを終えられなかった。
export type EnrollmentFinishFormState =
  | { status: "idle" }
  | {
      status:
        | "invalid_code"
        | "locked"
        | "rate_limited"
        | "rejected"
        | "not_pending"
        | "link_unusable"
        | "failed";
    };

export const initialEnrollmentFinishFormState: EnrollmentFinishFormState = {
  status: "idle",
};
