"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { clientIpFrom } from "@/lib/client-ip";
import { LOGIN_COOKIE, logOut } from "@/modules/account";

// ログアウト(基本設計書の AUTH-031 の表の「ログアウト」)の入口。操作をした画面のログインの状態だけを終わらせる。
// 状態を変える操作は、GET では受けず、送り元を確かめる Server Actions で受ける(AUTH-002)。
// ログインの状態を終わらせられなくても、Cookie は消す(本人がログアウトを選んだため)。
export async function submitLogout(): Promise<void> {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(LOGIN_COOKIE.accessToken)?.value;
  if (accessToken) {
    await logOut(accessToken, clientIpFrom(await headers()));
  }
  cookieStore.delete({ name: LOGIN_COOKIE.accessToken, path: "/" });
  cookieStore.delete({ name: LOGIN_COOKIE.refreshToken, path: "/" });
  redirect("/");
}
