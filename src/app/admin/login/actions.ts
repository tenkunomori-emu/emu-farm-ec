"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { isHumanRequest } from "@/lib/bot-check";
import { clientIpFrom } from "@/lib/client-ip";
import {
  ADMIN_LOGIN_PATH,
  ADMIN_SECOND_FACTOR_PATH,
  currentLoginCookieOptions,
  LOGIN_COOKIE,
  logIn,
  logOut,
  normalizeEmail,
  RESET_MARKER_COOKIE,
} from "@/modules/account";

import type { AdminLoginFormState } from "./state";

// 管理者のログイン(SCR-044)の入口(基本設計書の SYS-050)。入力を確かめ、モジュールを呼ぶだけにする。
// 決まりは、会員のログインの入口(src/app/(shop)/login/actions.ts)と同じで、違うのは次の3つである。
// - モジュールを、管理者の入口(entrance を admin)として呼ぶ。会員のアカウントは、パスワードの間違いと同じ結果になる(AUTH-011、AUTH-012)。
// - パスワードを確かめたあとは、ログインの途中である(AUTH-023)。移る先は、2段階認証の確認(SCR-025)だけで、戻るページは受け取らない。
// - 再設定のあとの印の Cookie は、パスを管理者の入口にして渡している(src/app/password-reset/confirm/actions.ts)。
export async function submitAdminLogin(
  _previous: AdminLoginFormState,
  formData: FormData,
): Promise<AdminLoginFormState> {
  const enteredEmail = text(formData.get("email"));
  if (!(await isHumanRequest())) {
    return { status: "rejected", email: enteredEmail };
  }

  const email = normalizeEmail(enteredEmail);
  const password = text(formData.get("password"));
  if (email === "" || password === "") {
    return { status: "invalid", email: enteredEmail };
  }

  const clientIp = clientIpFrom(await headers());
  const cookieStore = await cookies();
  const resetMarker = cookieStore.get(RESET_MARKER_COOKIE)?.value ?? null;
  const result = await logIn(
    { email, password, resetMarker },
    clientIp,
    "admin",
  );
  if (result.status !== "logged_in") {
    return { status: result.status, email: enteredEmail };
  }

  // この画面で前にログインしていたときは、そのログインの状態を終わらせてから、置き換える(AUTH-033)。
  const previousAccessToken = cookieStore.get(LOGIN_COOKIE.accessToken)?.value;
  if (previousAccessToken) {
    await logOut(previousAccessToken, clientIp);
  }

  if (resetMarker !== null) {
    cookieStore.delete({ name: RESET_MARKER_COOKIE, path: ADMIN_LOGIN_PATH });
  }

  const options = currentLoginCookieOptions();
  cookieStore.set(LOGIN_COOKIE.accessToken, result.tokens.accessToken, options);
  cookieStore.set(
    LOGIN_COOKIE.refreshToken,
    result.tokens.refreshToken,
    options,
  );
  redirect(ADMIN_SECOND_FACTOR_PATH);
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
