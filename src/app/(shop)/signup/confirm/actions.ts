"use server";

import { confirmRegistration } from "@/modules/account";

import type { ConfirmFormState } from "./state";

// 登録の確認のページ(SCR-023)の「登録を完了する」の入口(基本設計書の SYS-050)。
// リンクを開いただけでは、何も変えない。このボタンが押されたときにだけ、会員にする(AUTH-017)。
export async function completeRegistration(
  _previous: ConfirmFormState,
  formData: FormData,
): Promise<ConfirmFormState> {
  const token = formData.get("token");
  return {
    status: await confirmRegistration(typeof token === "string" ? token : ""),
  };
}
