"use server";

import { cookies, headers } from "next/headers";

import { isHumanRequest } from "@/lib/bot-check";
import { clientIpFrom } from "@/lib/client-ip";
import {
  moveAfterLogin,
  pathAfterPassword,
  sendAfterResponse,
  setLoginCookies,
} from "@/lib/login-flow";
import {
  LOGIN_COOKIE,
  logIn,
  logOut,
  normalizeEmail,
  RESET_MARKER_COOKIE,
  safeNextPath,
} from "@/modules/account";

import type { LoginFormState } from "./state";

// ログイン(SCR-024)の入口(基本設計書の SYS-050)。入力を確かめ、モジュールを呼ぶだけにする。
//
// 最初に、人のブラウザからの送信かどうかを確かめる(AUTH-042、AUTH-044)。確かめられない送信は、入力を見ずに断る。
// 同じ送り元から続く送信は、この入口に届く前に、Vercel のファイアウォールが止める(AUTH-043)。
//
// ログインできたら、ログインの状態を Cookie に持たせ(AUTH-002)、ログインの前に開こうとしたページか、
// 注文の履歴(SCR-029)に移る。移り方は、src/lib/login-flow.ts の moveAfterLogin が決める(Issue #284)。
//
// 2段階認証が要る会員(生産者の役割)は、2段階認証の確認(SCR-025)に移り、
// 戻るページは、2段階目を終えたあとに使う(AUTH-013、AUTH-023)。確認済みの手段がない会員には、
// 手段を登録するためのリンク(IF-088)を、応答を返したあとに送る(FR-248)。
export async function submitLogin(
  _previous: LoginFormState,
  formData: FormData,
): Promise<LoginFormState> {
  // 入れられたメールアドレスは、どの結果でも返し、入力欄に戻す(state.ts)。
  const enteredEmail = text(formData.get("email"));
  if (!(await isHumanRequest())) {
    return { status: "rejected", email: enteredEmail };
  }

  const email = normalizeEmail(enteredEmail);
  const password = text(formData.get("password"));
  if (email === "" || password === "") {
    return { status: "invalid", email: enteredEmail };
  }

  const requestHeaders = await headers();
  const clientIp = clientIpFrom(requestHeaders);
  const cookieStore = await cookies();
  // パスワードの再設定を終えたブラウザの印(AUTH-027)。あれば、ログインの制限の間も受け付ける。
  const resetMarker = cookieStore.get(RESET_MARKER_COOKIE)?.value ?? null;
  const result = await logIn({ email, password, resetMarker }, clientIp);
  if (result.status !== "logged_in") {
    return { status: result.status, email: enteredEmail };
  }

  // この画面で前にログインしていたときは、そのログインの状態を終わらせてから、置き換える。
  // 終わらせないと、Cookie から消えたログインの状態の記録が、期限なく残るためである(AUTH-033)。
  const previousAccessToken = cookieStore.get(LOGIN_COOKIE.accessToken)?.value;
  if (previousAccessToken) {
    await logOut(previousAccessToken, clientIp);
  }

  // 印は、ログインを終えると使えなくなる(AUTH-027)。使えなくしたときだけ、Cookie を消す。
  if (resetMarker !== null && result.resetMarkerUsed) {
    cookieStore.delete({ name: RESET_MARKER_COOKIE, path: "/login" });
  }

  setLoginCookies(cookieStore, result.tokens);
  if (result.enrollmentLink?.status === "sent") {
    sendAfterResponse([result.enrollmentLink.notificationId]);
  }
  const next = safeNextPath(text(formData.get("next")));
  return {
    status: "logged_in",
    to: moveAfterLogin(formData, pathAfterPassword(result, next, next)),
  };
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
