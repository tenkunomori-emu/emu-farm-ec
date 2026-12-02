"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { isHumanRequest } from "@/lib/bot-check";
import { clientIpFrom } from "@/lib/client-ip";
import {
  deleteResetMarkerCookies,
  readLoginTokens,
  sendAfterResponse,
  setLoginCookies,
} from "@/lib/login-flow";
import {
  finishAddition,
  finishEnrollment,
  LOGIN_COOKIE,
  type LoginTokens,
  logInForEnrollment,
  logOut,
  normalizeEmail,
  reauthenticateForAddition,
  removeSecondFactor,
  SECOND_FACTOR_METHODS_PATH,
  startAddition,
  startEnrollment,
} from "@/modules/account";

import type {
  AdditionFinishFormState,
  AdditionStartFormState,
  EnrollmentFinishFormState,
  EnrollmentLoginFormState,
  EnrollmentStartFormState,
  ReauthenticationFormState,
  RemovalFormState,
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
// 応答を返したあとに送って、手段の一覧へ移る。一覧では、2つ目の手段の登録を勧める(FR-227、SCR-004)。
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
      redirect(SECOND_FACTOR_METHODS_PATH);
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

// ここから、ログインを終えた人の手段の追加と削除の入口(FR-226、FR-244、FR-251)。
// コードが合うと、Supabase の認証は新しいトークンを出し、前のリフレッシュトークンは使えなくなる。
// このため、結果に tokens があれば、結果によらず、Cookie に書く(議事録_2026_1202)。

// 追加の前の確かめ直し。パスワードと今の手段のコードが合えば、同じページを開き直し、10分の間、追加を受け付ける。
export async function submitReauthentication(
  _previous: ReauthenticationFormState,
  formData: FormData,
): Promise<ReauthenticationFormState> {
  if (!(await isHumanRequest())) {
    return { status: "rejected" };
  }
  const cookieStore = await cookies();
  const tokens = readLoginTokens(cookieStore);
  if (!tokens) {
    return { status: "not_signed_in" };
  }
  const result = await reauthenticateForAddition(
    tokens,
    text(formData.get("password")),
    code(formData),
    clientIpFrom(await headers()),
  );
  writeTokens(cookieStore, result.tokens);
  switch (result.status) {
    case "reauthenticated":
      redirect(SECOND_FACTOR_METHODS_PATH);
    case "failed":
    case "locked":
    case "rate_limited":
    case "not_signed_in":
      return { status: result.status };
    case "last_factor":
    case "not_found":
      // 追加の確かめ直しでは、消す手段を渡さないため、起きない。
      return { status: "failed" };
  }
}

// 追加を始める。QR コードと、手で入れる文字を返す(SCR-004)。
export async function submitAdditionStart(): Promise<AdditionStartFormState> {
  if (!(await isHumanRequest())) {
    return { status: "rejected" };
  }
  const tokens = readLoginTokens(await cookies());
  if (!tokens) {
    return { status: "not_signed_in" };
  }
  return startAddition(tokens, clientIpFrom(await headers()));
}

// 認証アプリに出たコードで、追加を終える。合えば、登録の知らせ(IF-089)を応答のあとに送り、同じページを開き直す。
export async function submitAdditionFinish(
  _previous: AdditionFinishFormState,
  formData: FormData,
): Promise<AdditionFinishFormState> {
  if (!(await isHumanRequest())) {
    return { status: "rejected" };
  }
  const cookieStore = await cookies();
  const tokens = readLoginTokens(cookieStore);
  if (!tokens) {
    return { status: "not_signed_in" };
  }
  const result = await finishAddition(
    tokens,
    text(formData.get("factorId")),
    code(formData),
    clientIpFrom(await headers()),
  );
  switch (result.status) {
    case "added":
      setLoginCookies(cookieStore, result.tokens);
      sendAfterResponse(result.notificationIds);
      redirect(SECOND_FACTOR_METHODS_PATH);
    case "rejected":
      setLoginCookies(cookieStore, result.tokens);
      sendAfterResponse(result.notificationIds);
      return { status: "failed" };
    case "invalid_code":
    case "locked":
    case "rate_limited":
    case "reauthentication_required":
    case "not_signed_in":
    case "restart":
      return { status: result.status };
  }
}

// 手段を1つ消す。パスワードと、残す手段のコードが合えば、消して、削除の知らせ(IF-089)を応答のあとに送り、
// 同じページを開き直す。この画面を除く、その人のログインの状態は、すべて終わる(FR-250)。
export async function submitRemoval(
  _previous: RemovalFormState,
  formData: FormData,
): Promise<RemovalFormState> {
  if (!(await isHumanRequest())) {
    return { status: "rejected" };
  }
  const cookieStore = await cookies();
  const tokens = readLoginTokens(cookieStore);
  if (!tokens) {
    return { status: "not_signed_in" };
  }
  const result = await removeSecondFactor(
    tokens,
    text(formData.get("factorId")),
    text(formData.get("password")),
    code(formData),
    clientIpFrom(await headers()),
  );
  writeTokens(cookieStore, result.tokens);
  switch (result.status) {
    case "removed":
      sendAfterResponse(result.notificationIds);
      redirect(SECOND_FACTOR_METHODS_PATH);
    case "rejected":
      return { status: "failed" };
    case "failed":
    case "locked":
    case "rate_limited":
    case "not_signed_in":
    case "last_factor":
    case "not_found":
      return { status: result.status };
  }
}

function writeTokens(
  cookieStore: Awaited<ReturnType<typeof cookies>>,
  tokens: LoginTokens | undefined,
): void {
  if (tokens) {
    setLoginCookies(cookieStore, tokens);
  }
}

// 認証アプリは、コードを「123 456」のように空けて示すことがあるため、空白を除く。
function code(formData: FormData): string {
  return text(formData.get("code")).replace(/\s/g, "");
}

function enrollmentPath(linkToken: string): string {
  return `${SECOND_FACTOR_METHODS_PATH}?token=${encodeURIComponent(linkToken)}`;
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
