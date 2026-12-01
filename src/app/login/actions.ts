"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { isHumanRequest } from "@/lib/bot-check";
import { clientIpFrom } from "@/lib/client-ip";
import {
  currentLoginCookieOptions,
  LOGIN_COOKIE,
  logIn,
  logOut,
  normalizeEmail,
  safeNextPath,
} from "@/modules/account";

import type { LoginFormState } from "./state";

// ログイン(SCR-024)の入口(基本設計書の SYS-050)。入力を確かめ、モジュールを呼ぶだけにする。
//
// 最初に、人のブラウザからの送信かどうかを確かめる(AUTH-042、AUTH-044)。確かめられない送信は、入力を見ずに断る。
// 同じ送り元から続く送信は、この入口に届く前に、Vercel のファイアウォールが止める(AUTH-043)。
//
// ログインできたら、ログインの状態を Cookie に持たせ(AUTH-002)、ログインの前に開こうとしたページか、
// 注文の履歴(SCR-029)に移る。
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
  const result = await logIn({ email, password }, clientIp);
  if (result.status !== "logged_in") {
    return { status: result.status, email: enteredEmail };
  }

  const cookieStore = await cookies();
  // この画面で前にログインしていたときは、そのログインの状態を終わらせてから、置き換える。
  // 終わらせないと、Cookie から消えたログインの状態の記録が、期限なく残るためである(AUTH-033)。
  const previousAccessToken = cookieStore.get(LOGIN_COOKIE.accessToken)?.value;
  if (previousAccessToken) {
    await logOut(previousAccessToken, clientIp);
  }

  const options = currentLoginCookieOptions();
  cookieStore.set(LOGIN_COOKIE.accessToken, result.tokens.accessToken, options);
  cookieStore.set(
    LOGIN_COOKIE.refreshToken,
    result.tokens.refreshToken,
    options,
  );
  redirect(safeNextPath(text(formData.get("next"))));
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
