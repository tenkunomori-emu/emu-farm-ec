import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import {
  ADMIN_HOME_PATH,
  ADMIN_LOGIN_PATH,
  ADMIN_SECOND_FACTOR_PATH,
  getLoginStatus,
  LOGIN_COOKIE,
  type LoginStatus,
} from "@/modules/account";

// この画面の管理者のログインの状態を返す。管理者のログインの状態でないときは、null を返す。
// 求めのたびに、データベースで確かめる(基本設計書の AUTH-030)。管理者の画面と、2段階認証の確認のページは、
// proxy に任せず、それぞれの中で呼ぶ。
export async function getCurrentAdminLoginStatus(): Promise<
  LoginStatus["status"] | null
> {
  const accessToken = (await cookies()).get(LOGIN_COOKIE.accessToken)?.value;
  if (!accessToken) {
    return null;
  }
  const current = await getLoginStatus(accessToken);
  return current?.accountKind === "admin" ? current.status : null;
}

// 管理者の画面(SCR-046 から先)の確かめ。2段階目を終えた管理者だけを通す(AUTH-008、AUTH-013)。
// ログインの途中の管理者は、2段階認証の確認(SCR-025)へ、それ以外(ログインしていない人、会員)は、管理者の入口へ移す。
export async function requireSignedInAdmin(): Promise<void> {
  const status = await getCurrentAdminLoginStatus();
  if (status === "second_factor_required") {
    redirect(ADMIN_SECOND_FACTOR_PATH);
  }
  if (status !== "signed_in") {
    redirect(ADMIN_LOGIN_PATH);
  }
}

// 2段階認証の確認(SCR-025)の確かめ。ログインの途中の管理者だけを通す(AUTH-023)。
// 2段階目を終えた管理者は、管理者の画面へ、それ以外は、管理者の入口へ移す。
export async function requirePendingAdmin(): Promise<void> {
  const status = await getCurrentAdminLoginStatus();
  if (status === "signed_in") {
    redirect(ADMIN_HOME_PATH);
  }
  if (status !== "second_factor_required") {
    redirect(ADMIN_LOGIN_PATH);
  }
}
