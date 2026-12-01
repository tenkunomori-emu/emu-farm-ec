import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import {
  getCurrentMemberId,
  getLoginStatus,
  LOGIN_COOKIE,
  LOGIN_PATH,
  SECOND_FACTOR_PATH,
} from "@/modules/account";

// ログインしている会員の id を返す。ログインしていないとき、受け付けないログインの状態のときは、null を返す。
// 求めのたびに、データベースで確かめる(基本設計書の AUTH-030)。ログインしている人だけが使えるページと
// Server Actions は、proxy に任せず、それぞれの中で呼ぶ。
export async function getLoggedInMemberId(): Promise<string | null> {
  const accessToken = (await cookies()).get(LOGIN_COOKIE.accessToken)?.value;
  if (!accessToken) {
    return null;
  }
  return getCurrentMemberId(accessToken);
}

// ログインしている会員の id を返す。ログインしていないときは、ログインのページへ移す。
// ログインの途中(2段階目を終えていない。AUTH-023)の会員は、2段階認証の確認(SCR-025)へ移す(AUTH-013)。
// currentPath は、ログインのあとに戻るページである。
export async function requireLoggedInMemberId(
  currentPath: string,
): Promise<string> {
  const accessToken = (await cookies()).get(LOGIN_COOKIE.accessToken)?.value;
  const memberId = accessToken ? await getCurrentMemberId(accessToken) : null;
  if (memberId) {
    return memberId;
  }
  const next = encodeURIComponent(currentPath);
  const loginStatus = accessToken ? await getLoginStatus(accessToken) : null;
  if (
    loginStatus?.status === "second_factor_required" &&
    loginStatus.accountKind === "member"
  ) {
    redirect(`${SECOND_FACTOR_PATH}?next=${next}`);
  }
  redirect(`${LOGIN_PATH}?next=${next}`);
}
