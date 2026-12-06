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
  ADMIN_HOME_PATH,
  ADMIN_LOGIN_PATH,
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
// - パスワードを確かめたあとは、ログインの途中である(AUTH-023)。移る先は、2段階認証の確認(SCR-025)で、戻るページは受け取らない。
//   確認済みの手段がない管理者には、手段を登録するためのリンク(IF-088)を、応答を返したあとに送る(FR-248)。
// - 再設定のあとの印の Cookie は、パスを管理者の入口にして渡している(src/app/password-reset/confirm/actions.ts)。
//   パスワードが合っても、ログインを終えていないため、印は消さない(AUTH-027)。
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

  // 管理者は、パスワードが合っただけではログインを終えていないため、印は残る(AUTH-023、AUTH-027)。
  // 2段階目を終えたときに使えなくする(src/app/second-factor/actions.ts)。使えなくしたときだけ、Cookie を消す。
  if (resetMarker !== null && result.resetMarkerUsed) {
    cookieStore.delete({ name: RESET_MARKER_COOKIE, path: ADMIN_LOGIN_PATH });
  }

  setLoginCookies(cookieStore, result.tokens);
  if (result.enrollmentLink?.status === "sent") {
    sendAfterResponse([result.enrollmentLink.notificationId]);
  }
  // 管理者には、いつも2段階認証が要る(AUTH-008)。要らないと返ったときも、管理者の画面が確かめる(AUTH-030)。
  return {
    status: "logged_in",
    to: moveAfterLogin(formData, pathAfterPassword(result, ADMIN_HOME_PATH)),
  };
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
