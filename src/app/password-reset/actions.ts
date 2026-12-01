"use server";

import { after } from "next/server";

import { isHumanRequest } from "@/lib/bot-check";
import {
  isValidEmail,
  normalizeEmail,
  requestPasswordReset,
} from "@/modules/account";
import { sendNotification } from "@/modules/notification";

import type { PasswordResetRequestFormState } from "./state";

// パスワードの再設定の申し込み(SCR-026)の入口(基本設計書の SYS-050)。入力を確かめ、モジュールを呼ぶだけにする。
//
// 最初に、人のブラウザからの送信かどうかを確かめる(AUTH-042、AUTH-044)。確かめられない送信は、入力を見ずに断る。
// 同じ送り元から続く送信は、この入口に届く前に、Vercel のファイアウォールが止める(AUTH-043)。
//
// メールアドレスの形が正しければ、登録されていても、いなくても、同じ表示をすぐに返す。
// 申し込みの処理とメールの送信は、after() で、応答を返したあとに行う。
// 画面の表示でも、応答の時間でも、登録されているメールアドレスかどうかを見分けられないようにするためである(FR-152)。
export async function submitPasswordResetRequest(
  _previous: PasswordResetRequestFormState,
  formData: FormData,
): Promise<PasswordResetRequestFormState> {
  const enteredEmail = text(formData.get("email"));
  if (!(await isHumanRequest())) {
    return { status: "rejected", email: enteredEmail };
  }

  const email = normalizeEmail(enteredEmail);
  if (!isValidEmail(email)) {
    return { status: "invalid", email: enteredEmail };
  }

  after(async () => {
    try {
      const notificationId = await requestPasswordReset(email);
      if (notificationId) {
        // 送れなかったメールは、定期実行の処理が送り直す(IF-105)。
        await sendNotification(notificationId);
      }
    } catch (error) {
      // 利用者には、もう応答を返している。失敗は、ログに残す(NFR-022)。メールアドレスは、ログに出さない。
      console.error("パスワードの再設定の申し込みの処理に失敗した", error);
    }
  });
  return { status: "accepted" };
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
