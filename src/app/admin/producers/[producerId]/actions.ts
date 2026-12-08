"use server";

import { redirect } from "next/navigation";

import { sendAfterResponse } from "@/lib/login-flow";
import {
  ADMIN_LOGIN_PATH,
  removeProducerSecondFactors,
} from "@/modules/account";
import { changeProducerFeeRate } from "@/modules/producer";

import { adminAccessToken } from "../../access-token";
import {
  type FeeRateFormState,
  producerDetailPath,
  PRODUCERS_PATH,
} from "../state";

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

// 2段階認証の手段の登録をすべて消す(FR-234、FR-245、FR-254)。確かめのページのフォームから受ける。
// オーナーとスタッフの両方が使える。管理者かは、モジュールとデータベースの関数の両方で確かめる(AUTH-039、SYS-018)。
// 消したときは、応答のあとに、本人へ知らせを送る(FR-228、IF-105)。結果は、生産者の詳細のページに示す。
export async function submitSecondFactorRemoval(
  formData: FormData,
): Promise<void> {
  const producerId = text(formData.get("producerId"));
  const accessToken = await adminAccessToken();

  const result = await removeProducerSecondFactors(accessToken, producerId);
  switch (result.status) {
    case "removed":
      sendAfterResponse(result.notificationIds);
      redirect(
        `${producerDetailPath(producerId)}?result=second_factors_removed`,
      );
    case "no_factors":
      redirect(`${producerDetailPath(producerId)}?result=no_second_factors`);
    case "not_producer":
      // 生産者の id の形が違うときは、詳細のページを開けないため、一覧に戻す。
      redirect(
        UUID_PATTERN.test(producerId)
          ? `${producerDetailPath(producerId)}?result=second_factors_not_producer`
          : PRODUCERS_PATH,
      );
    case "not_signed_in":
      redirect(ADMIN_LOGIN_PATH);
  }
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
