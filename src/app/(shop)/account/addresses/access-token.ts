import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { requireLoggedInMemberId } from "@/lib/current-member";
import { LOGIN_COOKIE, LOGIN_PATH } from "@/modules/account";

// ログインを終えた会員のアクセストークンを返す。ログインしていないときは、ログインのページへ移す。
// 求めのたびに、データベースで確かめる(AUTH-030)。読み書きは、このトークンで行い、行ごとの決まりでも守る(SYS-018)。
export async function memberAccessToken(currentPath: string): Promise<string> {
  await requireLoggedInMemberId(currentPath);
  const accessToken = (await cookies()).get(LOGIN_COOKIE.accessToken)?.value;
  if (!accessToken) {
    redirect(`${LOGIN_PATH}?next=${encodeURIComponent(currentPath)}`);
  }
  return accessToken;
}
