"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { isHumanRequest } from "@/lib/bot-check";
import { clientIpFrom } from "@/lib/client-ip";
import { getCurrentLoginStatus } from "@/lib/current-login";
import {
  deleteResetMarkerCookies,
  moveAfterLogin,
  pathAfterSecondFactor,
  readLoginTokens,
  sendAfterResponse,
  setLoginCookies,
} from "@/lib/login-flow";
import {
  ADMIN_LOGIN_PATH,
  LOGIN_COOKIE,
  LOGIN_PATH,
  logOut,
  SECOND_FACTOR_PATH,
  verifySecondFactor,
  withNextPath,
} from "@/modules/account";

import type { SecondFactorCodeFormState } from "./state";

// 2段階認証の確認(SCR-025)の入口(基本設計書の SYS-050)。入力を確かめ、モジュールを呼ぶだけにする。
// 最初に、人のブラウザからの送信かどうかを確かめる(AUTH-042、AUTH-044)。
// 同じ送り元から続く送信は、この入口に届く前に、Vercel のファイアウォールが止める(AUTH-043)。
//
// コードが合ったら、新しいトークンを Cookie に置き(AUTH-002)、再設定のあとの印の Cookie を消し(AUTH-027)、
// 手段の登録の知らせ(IF-089)を、応答を返したあとに送って、終えたあとの画面へ移る。
// 移り方は、src/lib/login-flow.ts の moveAfterLogin が決める(Issue #284)。
export async function submitSecondFactorCode(
  _previous: SecondFactorCodeFormState,
  formData: FormData,
): Promise<SecondFactorCodeFormState> {
  if (!(await isHumanRequest())) {
    return { status: "rejected" };
  }

  // 戻るページ(会員だけ)。この入口から、ログインのページか、2段階認証の確認へ移すときも、引き継ぐ(AUTH-046)。
  const next = text(formData.get("next"));
  const cookieStore = await cookies();
  const tokens = readLoginTokens(cookieStore);
  if (!tokens) {
    redirect(withNextPath(LOGIN_PATH, next));
  }
  // 認証アプリは、コードを「123 456」のように空けて示すことがあるため、空白を除く。
  const code = text(formData.get("code")).replace(/\s/g, "");

  const result = await verifySecondFactor(
    tokens,
    code,
    clientIpFrom(await headers()),
  );
  switch (result.status) {
    case "verified":
      setLoginCookies(cookieStore, result.tokens);
      deleteResetMarkerCookies(cookieStore);
      sendAfterResponse(result.notificationIds);
      return {
        status: "verified",
        to: moveAfterLogin(
          formData,
          pathAfterSecondFactor(result.accountKind, next || undefined),
        ),
      };
    case "not_pending":
    case "no_factor":
      // ログインの途中でない、または、確認済みの手段がない。どこへ移るかは、ページが決める。
      redirect(withNextPath(SECOND_FACTOR_PATH, next));
    case "rejected":
    case "link_unusable":
      return { status: "failed" };
    case "invalid_code":
    case "locked":
    case "rate_limited":
      return { status: result.status };
  }
}

// ログインの途中の人のログアウト(AUTH-031 の表の「ログアウト」)。終えたあとは、その人の入口へ移る。
// ログインの途中の画面を開けるのは本人だけのため、管理者には、管理者の入口を示してよい(SCR-044)。
export async function submitPendingLogout(): Promise<void> {
  const loginStatus = await getCurrentLoginStatus();
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(LOGIN_COOKIE.accessToken)?.value;
  if (accessToken) {
    await logOut(accessToken, clientIpFrom(await headers()));
  }
  cookieStore.delete({ name: LOGIN_COOKIE.accessToken, path: "/" });
  cookieStore.delete({ name: LOGIN_COOKIE.refreshToken, path: "/" });
  redirect(
    loginStatus?.accountKind === "admin" ? ADMIN_LOGIN_PATH : LOGIN_PATH,
  );
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
