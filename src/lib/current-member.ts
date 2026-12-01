import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import {
  getCurrentMemberId,
  LOGIN_COOKIE,
  LOGIN_PATH,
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
// currentPath は、ログインのあとに戻るページである。
export async function requireLoggedInMemberId(
  currentPath: string,
): Promise<string> {
  const memberId = await getLoggedInMemberId();
  if (!memberId) {
    redirect(`${LOGIN_PATH}?next=${encodeURIComponent(currentPath)}`);
  }
  return memberId;
}
