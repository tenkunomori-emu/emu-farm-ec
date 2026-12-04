import type { PasswordError } from "@/modules/account";
import type { UnusableInvitationStatus } from "@/modules/producer";

// 招待を受ける画面(SCR-032)のフォームの状態。同意できたときは、完了のページへ移るため、状態は返さない。
//   idle: まだ送っていない。
//   invalid: 入力に誤りがある(パスワードの長さ、規約への同意)。errors に、誤りの種類が入る。
//   path_changed: 画面を開いたあとに、会員のアカウントの有無が変わった。画面を開き直してもらう。
//   retry_later: 退会したアカウントがまだ消えていないなど、今はアカウントを作れない。時間をおいて、もう一度押してもらう。
//   expired、superseded、used、cancelled、refused、not_found: リンクを使えなかった。何も変えていない。
// パスワードは返さない。同意のチェックは、入力欄に戻すために返す。
export type ConsentFormError = PasswordError | "terms_not_agreed";

export type ConsentFormInput = {
  agreedToProducerTerms: boolean;
  agreedToBuyerTerms: boolean;
};

export type ConsentFormState =
  | { status: "idle" }
  | { status: "invalid"; errors: ConsentFormError[]; input: ConsentFormInput }
  | { status: UnusableInvitationStatus | "path_changed" | "retry_later" };

export const initialConsentFormState: ConsentFormState = { status: "idle" };

// 新しいリンクを送らせるフォーム(FR-229)の状態。
//   idle: まだ送っていない。
//   sent: 招待されたメールアドレスに、新しいリンクのメールを送った。
//   rejected: 人のブラウザからの送信と確かめられなかったため、受け付けなかった(AUTH-042、AUTH-044)。
//   usable、superseded、used、cancelled、refused、not_found: 送らなかった。
export type ReissueFormState =
  | { status: "idle" | "sent" | "rejected" | "usable" }
  | { status: Exclude<UnusableInvitationStatus, "expired"> };

export const initialReissueFormState: ReissueFormState = { status: "idle" };

export const PRODUCER_INVITATION_DONE_PATH = "/producer-invitation/done";
