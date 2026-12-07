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
  SECOND_FACTOR_METHODS_PATH,
  SECOND_FACTOR_PATH,
  withNextPath,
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
// 戻るページを引き継いで、会員のログインへ移す(AUTH-046)。アカウントの種類が分からないため、管理者の入口へは移さない(SCR-044)。
export async function requirePendingSecondFactor(
  next?: string,
): Promise<PendingSecondFactor> {
  const accessToken = (await cookies()).get(LOGIN_COOKIE.accessToken)?.value;
  if (!accessToken) {
    redirect(withNextPath(LOGIN_PATH, next));
  }
  const loginStatus = await getLoginStatus(accessToken);
  if (loginStatus?.status === "signed_in") {
    redirect(pathAfterSecondFactor(loginStatus.accountKind, next));
  }
  const pending = await getPendingSecondFactor(accessToken);
  if (!pending) {
    redirect(withNextPath(LOGIN_PATH, next));
  }
  return pending;
}

// 2段階認証の手段(SCR-028)の、手段の一覧と、追加と削除の確かめ。ログインを終えた人だけを通す。
// ログインの途中の人は、2段階認証の確認へ移す。ログインしていない人と、1時間を過ぎたログインの途中の人は、
// 会員のログインへ移す。アカウントの種類が分からないため、管理者の入口へは移さない(SCR-044)。
// どちらも、このページを戻るページとして渡す(AUTH-046)。
export async function requireSignedInForMethods(): Promise<{
  accessToken: string;
  accountKind: LoginStatus["accountKind"];
}> {
  const accessToken = (await cookies()).get(LOGIN_COOKIE.accessToken)?.value;
  if (!accessToken) {
    redirect(withNextPath(LOGIN_PATH, SECOND_FACTOR_METHODS_PATH));
  }
  const loginStatus = await getLoginStatus(accessToken);
  if (loginStatus?.status === "second_factor_required") {
    redirect(withNextPath(SECOND_FACTOR_PATH, SECOND_FACTOR_METHODS_PATH));
  }
  if (loginStatus?.status !== "signed_in") {
    redirect(withNextPath(LOGIN_PATH, SECOND_FACTOR_METHODS_PATH));
  }
  return { accessToken, accountKind: loginStatus.accountKind };
}
