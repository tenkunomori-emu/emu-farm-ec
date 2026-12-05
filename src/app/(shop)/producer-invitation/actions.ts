"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";

import { isHumanRequest } from "@/lib/bot-check";
import { checkPassword, LOGIN_COOKIE } from "@/modules/account";
import { sendNotification } from "@/modules/notification";
import {
  acceptProducerInvitation,
  createProducerStripeAccount,
  reissueProducerInvitationLink,
} from "@/modules/producer";

import {
  type ConsentFormError,
  type ConsentFormState,
  PRODUCER_INVITATION_DONE_PATH,
  type ReissueFormState,
} from "./state";

// 招待を受ける画面(SCR-032)の入口(基本設計書の SYS-050)。入力を確かめ、モジュールを呼ぶだけにする。
// リンクを開いただけでは、何も変えない。同意が送られたときにだけ、リンクを使う(AUTH-017)。
// 会員のアカウントがない人は、パスワードを決め(FR-255)、購入者向けの利用規約とプライバシーポリシーにも同意する(FR-212)。
// どちらの道かは、画面が送る newMember で決めるが、データベースの関数が、書き込むときの状態で確かめ直す。
// パスワードは、返さず、ログにも出さない(AUTH-020)。
export async function submitConsent(
  _previous: ConsentFormState,
  formData: FormData,
): Promise<ConsentFormState> {
  const token = text(formData.get("token"));
  const newMember = formData.get("newMember") === "true";
  const input = {
    agreedToProducerTerms: formData.get("agreedToProducerTerms") === "on",
    agreedToBuyerTerms: formData.get("agreedToBuyerTerms") === "on",
  };
  const password = text(formData.get("password"));

  const errors: ConsentFormError[] = [];
  if (newMember) {
    const passwordError = checkPassword(password);
    if (passwordError) {
      errors.push(passwordError);
    }
  }
  if (
    !input.agreedToProducerTerms ||
    (newMember && !input.agreedToBuyerTerms)
  ) {
    errors.push("terms_not_agreed");
  }
  if (errors.length > 0) {
    return { status: "invalid", errors, input };
  }

  const result = await acceptProducerInvitation(token, {
    agreedToProducerTerms: input.agreedToProducerTerms,
    newMember: newMember
      ? { password, agreedToBuyerTerms: input.agreedToBuyerTerms }
      : undefined,
  });
  switch (result.status) {
    case "accepted": {
      // 生産者の Stripe のアカウントは、応答を返したあとに作る(IF-009)。同意の画面は、Stripe を待たない。
      // 作れなかったときは、1時間ごとの処理が作り直す(OPS-050)。作ったあとの読み直しで記録した知らせ(IF-083)を送る。
      const producerId = result.producerId;
      if (producerId) {
        after(async () => {
          try {
            const created = await createProducerStripeAccount(producerId);
            for (const notificationId of created.notificationIds) {
              await sendNotification(notificationId);
            }
          } catch (error) {
            console.error(
              "生産者の Stripe のアカウントを作る処理に失敗した",
              error,
            );
          }
        });
      }
      // その会員のログインの状態は、データベースですべて終わらせた(FR-253)。このブラウザの Cookie も消す。
      // 招待を受ける画面はログインが要らないため、ログインが要らない完了のページへ移す。
      const cookieStore = await cookies();
      cookieStore.delete({ name: LOGIN_COOKIE.accessToken, path: "/" });
      cookieStore.delete({ name: LOGIN_COOKIE.refreshToken, path: "/" });
      redirect(PRODUCER_INVITATION_DONE_PATH);
    }
    // 入口が先に確かめるため、ここには来ない。
    case "terms_not_agreed":
      return { status: "invalid", errors: ["terms_not_agreed"], input };
    default:
      return { status: result.status };
  }
}

// 期限の過ぎたリンクのページから、招待されたメールアドレスに新しいリンクを送らせる(FR-229)。
// 最初に、人のブラウザからの送信かどうかを確かめる(AUTH-042、AUTH-044)。確かめられない送信は、断る。
// 同じ送り元から続く送信は、この入口に届く前に、Vercel のファイアウォールが止める(AUTH-043)。
// 招待のメールは、応答を返したあとに送る。送れなかったメールは、定期実行の処理が送り直す(IF-105)。
export async function submitReissue(
  _previous: ReissueFormState,
  formData: FormData,
): Promise<ReissueFormState> {
  if (!(await isHumanRequest())) {
    return { status: "rejected" };
  }
  const result = await reissueProducerInvitationLink(
    text(formData.get("token")),
  );
  if (result.status !== "sent") {
    return { status: result.status };
  }
  const notificationId = result.notificationId;
  after(async () => {
    try {
      await sendNotification(notificationId);
    } catch (error) {
      // 本人には、もう応答を返している。失敗は、ログに残す(NFR-022)。メールアドレスは、ログに出さない。
      console.error("生産者の招待のメールを送る処理に失敗した", error);
    }
  });
  return { status: "sent" };
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
