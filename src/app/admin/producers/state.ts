// 生産者の一覧(SCR-047)の、招待のフォームの状態。招待を送れたときは、一覧へ移るため、状態は返さない。
//   idle: まだ送っていない。
//   invalid: メールアドレスの形が正しくない。
//   admin_email: 管理者のアカウントのメールアドレスのため、送らなかった(FR-004)。
//   already_producer: 生産者の会員のメールアドレスのため、送らなかった(生産者は会員1人につき1件まで。ENT-005)。
// email は、入れられた値である。誤りを返したときも、入れた値を入力欄に戻すために返す。
export type InvitationFormState =
  | { status: "idle" }
  | { status: "invalid" | "admin_email" | "already_producer"; email: string };

export const initialInvitationFormState: InvitationFormState = {
  status: "idle",
};

// 一覧に戻ったときに示す結果(?result=)。
export const INVITATION_RESULTS = {
  sent: "生産者の招待を送りました。",
  cancelled: "招待を取り消しました。",
  not_open: "この招待は、すでに受けられたか、ほかの画面で取り消されています。",
  admin_email:
    "このメールアドレスは、管理者のアカウントに使われているため、招待を送れません。この招待は受けられないため、取り消してください。",
  already_producer:
    "このメールアドレスの会員は、すでに生産者です。この招待は受けられないため、取り消してください。",
} as const;

export type InvitationResult = keyof typeof INVITATION_RESULTS;

export const PRODUCERS_PATH = "/admin/producers";

// 生産者の詳細(SCR-048)のページ。
export function producerDetailPath(producerId: string): string {
  return `${PRODUCERS_PATH}/${producerId}`;
}

// 生産者の詳細の、率のフォームの状態(FR-015)。率を変えたときは、詳細のページへ移るため、状態は返さない。
//   idle: まだ送っていない。
//   invalid_percent: 0以上100未満、小数2桁までの値でない。
//   unchanged: 今の率と同じため、何も変えなかった。
//   removed: 役割が外れた生産者のため、変えなかった。
//   not_owner: オーナーでないため、変えられなかった。
//   not_found: 記録にない生産者。
// percent は、入れられた値である。入れた値を入力欄に戻すために返す。
export type FeeRateFormState =
  | { status: "idle" }
  | {
      status:
        "invalid_percent" | "unchanged" | "removed" | "not_owner" | "not_found";
      percent: string;
    };

export const initialFeeRateFormState: FeeRateFormState = { status: "idle" };

export const FEE_RATE_MESSAGES = {
  invalid_percent:
    "率は、0以上100未満の数で、小数2桁までにしてください(例: 15、12.5)。",
  unchanged: "今の率と同じため、変えていません。",
  removed: "役割が外れた生産者の率は、変えられません。",
  not_owner: "アプリケーション手数料の率を変えられるのは、オーナーだけです。",
  not_found: "この生産者は見つかりません。",
} as const;

// 2段階認証の手段の登録をすべて消す前の、確かめのページ(FR-234)。
export function secondFactorRemovalPath(producerId: string): string {
  return `${producerDetailPath(producerId)}/second-factors/remove`;
}

// 詳細のページに戻ったときに示す結果(?result=)。
//   second_factors_removed: 手段の登録をすべて消した(FR-234)。
//   no_second_factors: 確認済みの手段がないため、何も消さなかった。
//   second_factors_not_producer: 役割のある生産者でないため、消さなかった。
export const PRODUCER_DETAIL_RESULTS = {
  fee_rate_changed: "アプリケーション手数料の率を変えました。",
  second_factors_removed:
    "2段階認証の手段の登録をすべて消し、この生産者のログインをすべて終わらせました。本人には、メールで知らせます。",
  no_second_factors:
    "この生産者には、確認済みの2段階認証の手段がないため、何も消していません。",
  second_factors_not_producer:
    "役割のある生産者ではないため、2段階認証の手段の登録は消していません。",
} as const;

export const SECOND_FACTOR_REMOVAL_MESSAGES = {
  removed: "役割が外れた生産者の、2段階認証の手段の登録は消せません。",
} as const;
