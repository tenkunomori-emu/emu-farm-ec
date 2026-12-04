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
