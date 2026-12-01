"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { isHumanRequest } from "@/lib/bot-check";
import { clientIpFrom } from "@/lib/client-ip";
import {
  deleteResetMarkerCookies,
  pathAfterSecondFactor,
  readLoginTokens,
  sendAfterResponse,
  setLoginCookies,
} from "@/lib/login-flow";
import {
  finishEnrollment,
  LOGIN_COOKIE,
  logInForEnrollment,
  logOut,
  normalizeEmail,
  SECOND_FACTOR_METHODS_PATH,
  startEnrollment,
} from "@/modules/account";

import type {
  EnrollmentFinishFormState,
  EnrollmentLoginFormState,
  EnrollmentStartFormState,
} from "./state";

// 2段階認証の手段(SCR-028)の、最初の登録の入口(基本設計書の SYS-050、FR-247)。入力を確かめ、モジュールを呼ぶだけにする。
// どの入口も、最初に、人のブラウザからの送信かどうかを確かめる(AUTH-042、AUTH-044)。
// 同じ送り元から続く送信は、この入口に届く前に、Vercel のファイアウォールが止める(AUTH-043)。
// リンクの値(token)は、ページの URL からフォームに渡す。登録は、この画面のログインの途中と、使えるリンクの両方がそろい、
// 同じアカウントを指すときだけ受け付ける。確かめるのは、モジュールである。

// リンクを開いた画面で、パスワードを確かめる(FR-247)。新しいリンクは送らない(FR-248)。
// パスワードが合ったら、ログインの途中を Cookie に置き、同じページを開き直して、登録に進む。
// 再設定のあとの印の Cookie は、ログインの入口のパスにしか届かないため、ここでは使わない(AUTH-027)。
export async function submitEnrollmentLogin(
  _previous: EnrollmentLoginFormState,
  formData: FormData,
): Promise<EnrollmentLoginFormState> {
  const enteredEmail = text(formData.get("email"));
  if (!(await isHumanRequest())) {
    return { status: "rejected", email: enteredEmail };
  }

  const email = normalizeEmail(enteredEmail);
  const password = text(formData.get("password"));
  const linkToken = text(formData.get("token"));
  if (email === "" || password === "") {
    return { status: "invalid", email: enteredEmail };
  }

  const clientIp = clientIpFrom(await headers());
  const result = await logInForEnrollment(
    { email, password, resetMarker: null },
    linkToken,
    clientIp,
  );
  if (result.status !== "logged_in") {
    return { status: result.status, email: enteredEmail };
  }

  // この画面で前にログインしていたときは、そのログインの状態を終わらせてから、置き換える(AUTH-033)。
  const cookieStore = await cookies();
  const previousAccessToken = cookieStore.get(LOGIN_COOKIE.accessToken)?.value;
  if (previousAccessToken) {
    await logOut(previousAccessToken, clientIp);
  }
  setLoginCookies(cookieStore, result.tokens);
  redirect(enrollmentPath(linkToken));
}

// 登録を始める。認証アプリに読ませる QR コードと、手で入れる文字を返す(SCR-004)。
// 開いたページで、ボタンを押したときだけ行う。リンクを開いただけでは、何も作らない(AUTH-017)。
export async function submitEnrollmentStart(
  _previous: EnrollmentStartFormState,
  formData: FormData,
): Promise<EnrollmentStartFormState> {
  if (!(await isHumanRequest())) {
    return { status: "rejected" };
  }
  const tokens = readLoginTokens(await cookies());
  if (!tokens) {
    return { status: "not_pending" };
  }
  return startEnrollment(
    tokens,
    text(formData.get("token")),
    clientIpFrom(await headers()),
  );
}

// 認証アプリに出たコードで、登録を終える。合えば、ログインを終え(AUTH-029)、手段の登録の知らせ(IF-089)を
// 応答を返したあとに送って、終えたあとの画面へ移る。
export async function submitEnrollmentFinish(
  _previous: EnrollmentFinishFormState,
  formData: FormData,
): Promise<EnrollmentFinishFormState> {
  if (!(await isHumanRequest())) {
    return { status: "rejected" };
  }
  const cookieStore = await cookies();
  const tokens = readLoginTokens(cookieStore);
  if (!tokens) {
    return { status: "not_pending" };
  }

  const result = await finishEnrollment(
    tokens,
    text(formData.get("token")),
    text(formData.get("factorId")),
    // 認証アプリは、コードを「123 456」のように空けて示すことがあるため、空白を除く。
    text(formData.get("code")).replace(/\s/g, ""),
    clientIpFrom(await headers()),
  );
  switch (result.status) {
    case "verified":
      setLoginCookies(cookieStore, result.tokens);
      deleteResetMarkerCookies(cookieStore);
      sendAfterResponse(result.notificationIds);
      redirect(pathAfterSecondFactor(result.accountKind));
    case "rejected":
    case "no_factor":
      return { status: "failed" };
    case "invalid_code":
    case "locked":
    case "rate_limited":
    case "not_pending":
    case "link_unusable":
      return { status: result.status };
  }
}

function enrollmentPath(linkToken: string): string {
  return `${SECOND_FACTOR_METHODS_PATH}?token=${encodeURIComponent(linkToken)}`;
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
