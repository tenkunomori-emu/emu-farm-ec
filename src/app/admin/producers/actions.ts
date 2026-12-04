"use server";

import { after } from "next/server";
import { redirect } from "next/navigation";

import {
  ADMIN_LOGIN_PATH,
  isValidEmail,
  normalizeEmail,
} from "@/modules/account";
import { sendNotification } from "@/modules/notification";
import {
  cancelProducerInvitation,
  resendProducerInvitation,
  sendProducerInvitation,
} from "@/modules/producer";

import { adminAccessToken } from "../access-token";
import {
  type InvitationFormState,
  type InvitationResult,
  PRODUCERS_PATH,
} from "./state";

// 生産者の一覧(SCR-047)の入口(基本設計書の SYS-050)。入力を確かめ、モジュールを呼ぶだけにする。
// 状態を変える操作は、GET では受けず、送り元を確かめる Server Actions で受ける(AUTH-002)。
// 2段階目を終えた管理者かは、求めのたびに確かめ(AUTH-030)、データベースの関数でも確かめる(SYS-018)。

// 招待を送る(FR-001、FR-004、FR-219)。まだ受けられていない招待があるメールアドレスに送ると、送り直しになる。
export async function submitInvitation(
  _previous: InvitationFormState,
  formData: FormData,
): Promise<InvitationFormState> {
  const enteredEmail = text(formData.get("email"));
  const accessToken = await adminAccessToken();

  const email = normalizeEmail(enteredEmail);
  if (!isValidEmail(email)) {
    return { status: "invalid", email: enteredEmail };
  }
  const result = await sendProducerInvitation(accessToken, email);
  switch (result.status) {
    case "sent":
      sendAfterResponse(result.notificationId);
      finish("sent");
    case "admin_email":
    case "already_producer":
      return { status: result.status, email: enteredEmail };
    case "not_signed_in":
      redirect(ADMIN_LOGIN_PATH);
  }
}

// 一覧の行から、その招待を送り直す(FR-219)。招待の id で送り直す。メールアドレスで送り直すと、
// 一覧を開いたあとにほかの画面で取り消された招待が、新しい招待として作り直されるためである(FR-231)。
export async function resendInvitation(formData: FormData): Promise<void> {
  const accessToken = await adminAccessToken();
  const result = await resendProducerInvitation(
    accessToken,
    text(formData.get("invitationId")),
  );
  switch (result.status) {
    case "sent":
      sendAfterResponse(result.notificationId);
      finish("sent");
    case "not_open":
    case "admin_email":
    case "already_producer":
      // admin_email と already_producer は、招待を送ったあとに、そのメールアドレスで管理者のアカウントが作られたか、
      // その会員が生産者になったときだけ起きる。その招待は受けられない(FR-243、ENT-005)ため、取り消してもらう。
      finish(result.status);
    case "not_signed_in":
      redirect(ADMIN_LOGIN_PATH);
  }
}

// まだ受けられていない招待を取り消す(FR-231)。
export async function cancelInvitation(formData: FormData): Promise<void> {
  const accessToken = await adminAccessToken();
  const result = await cancelProducerInvitation(
    accessToken,
    text(formData.get("invitationId")),
  );
  switch (result.status) {
    case "cancelled":
    case "not_open":
      finish(result.status);
    case "not_signed_in":
      redirect(ADMIN_LOGIN_PATH);
  }
}

// 招待のメールは、応答を返したあとに送る。送れなかったメールは、定期実行の処理が送り直す(IF-105)。
function sendAfterResponse(notificationId: string): void {
  after(async () => {
    try {
      await sendNotification(notificationId);
    } catch (error) {
      // 管理者には、もう応答を返している。失敗は、ログに残す(NFR-022)。メールアドレスは、ログに出さない。
      console.error("生産者の招待のメールを送る処理に失敗した", error);
    }
  });
}

// 一覧へ戻り、結果を示す。
function finish(result: InvitationResult): never {
  redirect(`${PRODUCERS_PATH}?result=${result}`);
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
