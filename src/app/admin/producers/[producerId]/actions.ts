"use server";

import { redirect } from "next/navigation";

import { ADMIN_LOGIN_PATH } from "@/modules/account";
import { changeProducerFeeRate } from "@/modules/producer";

import { adminAccessToken } from "../../access-token";
import { type FeeRateFormState, producerDetailPath } from "../state";

// 生産者の詳細(SCR-048)の入口(基本設計書の SYS-050)。入力を受け取り、モジュールを呼ぶだけにする。
// 状態を変える操作は、GET では受けず、送り元を確かめる Server Actions で受ける(AUTH-002)。
// 2段階目を終えた管理者かは、求めのたびに確かめ(AUTH-030)、オーナーかは、モジュールとデータベースの関数の両方で確かめる(AUTH-039、SYS-018)。

// アプリケーション手数料の率を変える(FR-015、FR-279)。率の形は、モジュールが確かめる。
export async function submitFeeRate(
  _previous: FeeRateFormState,
  formData: FormData,
): Promise<FeeRateFormState> {
  const producerId = text(formData.get("producerId"));
  const percent = text(formData.get("percent"));
  const accessToken = await adminAccessToken();

  const result = await changeProducerFeeRate(accessToken, producerId, percent);
  switch (result.status) {
    case "changed":
      redirect(`${producerDetailPath(producerId)}?result=fee_rate_changed`);
    case "unchanged":
    case "invalid_percent":
    case "removed":
    case "not_owner":
    case "not_found":
      return { status: result.status, percent };
    case "not_signed_in":
      redirect(ADMIN_LOGIN_PATH);
  }
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
