import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { requireSignedInAdmin } from "@/lib/current-admin";
import { ADMIN_LOGIN_PATH, LOGIN_COOKIE } from "@/modules/account";

// 2段階目を終えた管理者のアクセストークンを返す。そうでないときは、requireSignedInAdmin が移す
// (ログインの途中は2段階認証の確認へ、それ以外は管理者の入口へ)。
// 求めのたびに、データベースで確かめる(AUTH-030)。読み書きは、このトークンのログインの状態で、データベースでも確かめる(SYS-018)。
export async function adminAccessToken(): Promise<string> {
  await requireSignedInAdmin();
  const accessToken = (await cookies()).get(LOGIN_COOKIE.accessToken)?.value;
  if (!accessToken) {
    redirect(ADMIN_LOGIN_PATH);
  }
  return accessToken;
}
