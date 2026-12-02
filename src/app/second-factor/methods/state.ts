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

// ここから、ログインを終えた人の手段の追加と削除(FR-226、FR-244、FR-251)のフォームの状態。
//   not_signed_in: この画面は、2段階認証を終えたログインの状態ではない(ログアウトした、ほかの画面で手段が消された、など)。
//   failed: パスワードかコードが違う。どちらが違うかは分けない。

// 追加の前の確かめ直し(パスワードと今の手段のコード)のフォームの状態。合ったときは、同じページを開き直す。
export type ReauthenticationFormState =
  | { status: "idle" }
  | {
      status:
        "failed" | "locked" | "rate_limited" | "rejected" | "not_signed_in";
    };

export const initialReauthenticationFormState: ReauthenticationFormState = {
  status: "idle",
};

// 追加を始めるボタンの状態。started のときは、QR コードと、手で入れる文字を示す(SCR-004)。
//   reauthentication_required: 確かめ直しから10分を過ぎた。
//   too_many: 登録できる手段の数の上限に届いた。
export type AdditionStartFormState =
  | { status: "idle" }
  | { status: "started"; factorId: string; qrCode: string; secret: string }
  | {
      status:
        | "reauthentication_required"
        | "too_many"
        | "rate_limited"
        | "rejected"
        | "not_signed_in";
    };

export const initialAdditionStartFormState: AdditionStartFormState = {
  status: "idle",
};

// 追加を終えるフォームの状態。追加したときは、同じページを開き直すため、状態は返さない。
//   restart: 始めた手段が見つからない(ほかの画面でコードを確かめたときに消えた)。最初からやり直す。
//   failed: コードは合ったが、この画面のログインの状態が消えていた。
export type AdditionFinishFormState =
  | { status: "idle" }
  | {
      status:
        | "invalid_code"
        | "locked"
        | "rate_limited"
        | "rejected"
        | "reauthentication_required"
        | "not_signed_in"
        | "restart"
        | "failed";
    };

export const initialAdditionFinishFormState: AdditionFinishFormState = {
  status: "idle",
};

// 削除のフォーム(パスワードと、残す手段のコード)の状態。消したときは、同じページを開き直すため、状態は返さない。
//   last_factor: ほかに確認済みの手段がないため、消せない(FR-244)。
//   not_found: 消す手段が、すでにない。
//   failed: パスワードかコードが違う。または、コードは合ったが消せなかった。
export type RemovalFormState =
  | { status: "idle" }
  | {
      status:
        | "failed"
        | "locked"
        | "rate_limited"
        | "rejected"
        | "not_signed_in"
        | "last_factor"
        | "not_found";
    };

export const initialRemovalFormState: RemovalFormState = { status: "idle" };
