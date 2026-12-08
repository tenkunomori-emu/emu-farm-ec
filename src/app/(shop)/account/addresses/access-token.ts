import "server-only";

import { requireLoggedInMember } from "@/lib/current-member";

// ログインを終えた会員のアクセストークンを返す。ログインしていないときは、ログインのページへ移す。
// 求めのたびに、データベースで確かめる(AUTH-030)。読み書きは、このトークンで行い、行ごとの決まりでも守る(SYS-018)。
export async function memberAccessToken(currentPath: string): Promise<string> {
  return (await requireLoggedInMember(currentPath)).accessToken;
}
