import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import {
  getLoginStatus,
  getPendingSecondFactor,
  LOGIN_COOKIE,
  LOGIN_PATH,
  type LoginStatus,
  type PendingSecondFactor,
} from "@/modules/account";

import { pathAfterSecondFactor } from "./login-flow";

// この画面のログインの状態と、アカウントの種類を返す。ログインしていないときは、null を返す。
// 求めのたびに、データベースで確かめる(基本設計書の AUTH-030)。
export async function getCurrentLoginStatus(): Promise<LoginStatus | null> {
  const accessToken = (await cookies()).get(LOGIN_COOKIE.accessToken)?.value;
  if (!accessToken) {
    return null;
  }
  return getLoginStatus(accessToken);
}

// 2段階認証の確認(SCR-025)の確かめ。ログインの途中の人だけを通し、その段階を返す(AUTH-023)。
// ログインを終えた人は、終えたあとの画面へ移す。ログインしていない人と、1時間を過ぎたログインの途中の人は、
// 会員のログインへ移す。アカウントの種類が分からないため、管理者の入口へは移さない(SCR-044)。
export async function requirePendingSecondFactor(
  next?: string,
): Promise<PendingSecondFactor> {
  const accessToken = (await cookies()).get(LOGIN_COOKIE.accessToken)?.value;
  if (!accessToken) {
    redirect(LOGIN_PATH);
  }
  const loginStatus = await getLoginStatus(accessToken);
  if (loginStatus?.status === "signed_in") {
    redirect(pathAfterSecondFactor(loginStatus.accountKind, next));
  }
  const pending = await getPendingSecondFactor(accessToken);
  if (!pending) {
    redirect(LOGIN_PATH);
  }
  return pending;
}
