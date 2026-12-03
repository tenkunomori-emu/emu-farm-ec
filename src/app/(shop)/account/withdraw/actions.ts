"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { requireLoggedInMemberId } from "@/lib/current-member";
import { clientIpFrom } from "@/lib/client-ip";
import { LOGIN_COOKIE, LOGIN_PATH, withdrawMember } from "@/modules/account";

import {
  WITHDRAWAL_DONE_PATH,
  WITHDRAWAL_PATH,
  type WithdrawalFormState,
} from "./state";

// 退会(SCR-031)の入口(基本設計書の SYS-050)。入力を確かめ、モジュールを呼ぶだけにする。
// 状態を変える操作は、GET では受けず、送り元を確かめる Server Actions で受ける(AUTH-002)。
// ログインを終えた会員かは、求めのたびに確かめる(AUTH-030)。退会の前に、パスワードを入れ直してもらう(AUTH-045)。
// 退会できたら、ログインの Cookie を消し、ログインが要らない完了のページへ移す。退会のページはログインが要るため、
// 同じページに完了を示すと、描き直しでログインのページへ移り、退会できたことが伝わらないためである(Issue #265)。
export async function submitWithdrawal(
  _previous: WithdrawalFormState,
  formData: FormData,
): Promise<WithdrawalFormState> {
  await requireLoggedInMemberId(WITHDRAWAL_PATH);
  const password = formData.get("password");
  if (typeof password !== "string" || password === "") {
    return { status: "invalid" };
  }

  const cookieStore = await cookies();
  const accessToken = cookieStore.get(LOGIN_COOKIE.accessToken)?.value;
  if (!accessToken) {
    redirect(`${LOGIN_PATH}?next=${encodeURIComponent(WITHDRAWAL_PATH)}`);
  }
  const result = await withdrawMember(
    accessToken,
    password,
    clientIpFrom(await headers()),
  );
  switch (result.status) {
    case "withdrawn":
      cookieStore.delete({ name: LOGIN_COOKIE.accessToken, path: "/" });
      cookieStore.delete({ name: LOGIN_COOKIE.refreshToken, path: "/" });
      redirect(WITHDRAWAL_DONE_PATH);
    case "not_signed_in":
      // ほかの画面で退会した、ログアウトした、などで、この画面のログインの状態が終わっている。
      redirect(`${LOGIN_PATH}?next=${encodeURIComponent(WITHDRAWAL_PATH)}`);
    default:
      return { status: result.status };
  }
}
