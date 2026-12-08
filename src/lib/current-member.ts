import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import {
  getCurrentMemberId,
  getLoginStatus,
  LOGIN_COOKIE,
  LOGIN_PATH,
  SECOND_FACTOR_PATH,
  withNextPath,
} from "@/modules/account";

// ログインを終えた会員の id と、その人のアクセストークン。データベースは、このトークンで呼び、行ごとの決まりでも守る(AUTH-040)。
export type LoggedInMember = { memberId: string; accessToken: string };

// ログインしている会員の id とアクセストークンを返す。ログインしていないとき、受け付けないログインの状態のときは、null を返す。
// 求めのたびに、データベースで確かめる(基本設計書の AUTH-030)。ログインしている人だけが使えるページと
// Server Actions は、proxy に任せず、それぞれの中で呼ぶ。
export async function getLoggedInMember(): Promise<LoggedInMember | null> {
  const accessToken = (await cookies()).get(LOGIN_COOKIE.accessToken)?.value;
  if (!accessToken) {
    return null;
  }
  const memberId = await getCurrentMemberId(accessToken);
  return memberId ? { memberId, accessToken } : null;
}

// ログインしている会員の id とアクセストークンを返す。ログインしていないときは、ログインのページへ移す。
// ログインの途中(2段階目を終えていない。AUTH-023)の会員は、2段階認証の確認(SCR-025)へ移す(AUTH-013)。
// 管理者のログインの状態の人は、会員のページを使えないため(AUTH-008)、会員としてログインできるよう、ログインのページへ移す。
// currentPath は、ログインのあとに戻るページである(AUTH-046)。
export async function requireLoggedInMember(
  currentPath: string,
): Promise<LoggedInMember> {
  const accessToken = (await cookies()).get(LOGIN_COOKIE.accessToken)?.value;
  const memberId = accessToken ? await getCurrentMemberId(accessToken) : null;
  if (accessToken && memberId) {
    return { memberId, accessToken };
  }
  const loginStatus = accessToken ? await getLoginStatus(accessToken) : null;
  if (
    loginStatus?.status === "second_factor_required" &&
    loginStatus.accountKind === "member"
  ) {
    redirect(withNextPath(SECOND_FACTOR_PATH, currentPath));
  }
  redirect(withNextPath(LOGIN_PATH, currentPath));
}

// ログインしている会員の id を返す。行き先の決まりは、requireLoggedInMember と同じである。
export async function requireLoggedInMemberId(
  currentPath: string,
): Promise<string> {
  return (await requireLoggedInMember(currentPath)).memberId;
}
