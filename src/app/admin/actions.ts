"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { clientIpFrom } from "@/lib/client-ip";
import { ADMIN_LOGIN_PATH, LOGIN_COOKIE, logOut } from "@/modules/account";

// 管理者のログアウトの入口(基本設計書の AUTH-031 の表の「ログアウト」)。決まりは、会員のログアウト
// (src/app/(shop)/account/actions.ts)と同じで、終えたあとは、管理者の入口へ移る(管理者の画面と購入者の画面は分ける。AUTH-008)。
// ログインの途中(AUTH-023)の管理者も、ここでログアウトできる。
export async function submitAdminLogout(): Promise<void> {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(LOGIN_COOKIE.accessToken)?.value;
  if (accessToken) {
    await logOut(accessToken, clientIpFrom(await headers()));
  }
  cookieStore.delete({ name: LOGIN_COOKIE.accessToken, path: "/" });
  cookieStore.delete({ name: LOGIN_COOKIE.refreshToken, path: "/" });
  redirect(ADMIN_LOGIN_PATH);
}
