"use server";

import { cookies } from "next/headers";

import {
  checkPassword,
  currentLoginCookieOptions,
  RESET_MARKER_COOKIE,
  RESET_MARKER_MAX_AGE_SECONDS,
  resetPassword,
} from "@/modules/account";

import type { NewPasswordFormState } from "./state";

// 新しいパスワードを決める(SCR-027)の入口(基本設計書の SYS-050)。入力を確かめ、モジュールを呼ぶだけにする。
// リンクを開いただけでは、何も変えない。新しいパスワードが送られたときにだけ、リンクを使う(AUTH-017)。
// 再設定できたら、このブラウザに、ログインの制限の間もログインを受け付ける印を渡す(AUTH-027)。
// 印の Cookie は、ログインの入口(/login)にだけ送られ、1時間で消える。パスワードは、返さず、ログにも出さない(AUTH-020)。
export async function submitNewPassword(
  _previous: NewPasswordFormState,
  formData: FormData,
): Promise<NewPasswordFormState> {
  const token = text(formData.get("token"));
  const password = text(formData.get("password"));

  const passwordError = checkPassword(password);
  if (passwordError) {
    return { status: "invalid", error: passwordError };
  }

  const result = await resetPassword(token, password);
  if (result.status !== "reset") {
    return { status: result.status };
  }

  const cookieStore = await cookies();
  cookieStore.set(RESET_MARKER_COOKIE, result.marker, {
    ...currentLoginCookieOptions(),
    path: "/login",
    maxAge: RESET_MARKER_MAX_AGE_SECONDS,
  });
  return { status: "reset" };
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
