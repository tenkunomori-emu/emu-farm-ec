"use server";

import { after } from "next/server";

import { isHumanRequest } from "@/lib/bot-check";
import {
  applyForRegistration,
  validateRegistrationApplication,
} from "@/modules/account";
import { sendNotification } from "@/modules/notification";

import type { SignupFormState } from "./state";

// 会員の登録の申し込み(SCR-022)の入口(基本設計書の SYS-050)。入力を確かめ、モジュールを呼ぶだけにする。
//
// 最初に、人のブラウザからの送信かどうかを確かめる(AUTH-042、AUTH-044)。確かめられない送信は、入力を見ずに断る。
// 同じ送り元から続く送信は、この入口に届く前に、Vercel のファイアウォールが止める(AUTH-043)。
//
// 入力に誤りがなければ、どのメールアドレスでも、同じ表示をすぐに返す。
// メールアドレスを分ける処理、アカウントを作る処理、メールの送信は、after() で、応答を返したあとに行う。
// 画面の表示でも、応答の時間でも、会員のメールアドレスかどうかを見分けられないようにするためである(FR-142)。
export async function submitRegistrationApplication(
  _previous: SignupFormState,
  formData: FormData,
): Promise<SignupFormState> {
  if (!(await isHumanRequest())) {
    return { status: "rejected" };
  }

  const validation = validateRegistrationApplication({
    email: text(formData.get("email")),
    password: text(formData.get("password")),
    agreedToTerms: formData.get("agreedToTerms") === "on",
  });
  if (!validation.ok) {
    return { status: "invalid", errors: validation.errors };
  }

  const { application } = validation;
  after(async () => {
    try {
      const notificationId = await applyForRegistration(application);
      if (notificationId) {
        // 送れなかったメールは、定期実行の処理が送り直す(IF-105)。
        await sendNotification(notificationId);
      }
    } catch (error) {
      // 利用者には、もう応答を返している。失敗は、ログに残す(NFR-022)。パスワードは、ログに出さない(AUTH-020)。
      console.error("会員の登録の申し込みの処理に失敗した", error);
    }
  });
  return { status: "accepted" };
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
