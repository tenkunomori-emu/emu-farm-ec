"use server";

import { redirect } from "next/navigation";

import { getLoggedInMember } from "@/lib/current-member";
import {
  type LegalNoticeInput,
  type PageInput,
  saveProducerLegalNotice,
  saveProducerPage,
  saveProducerShippingOrigin,
  saveProducerYamatoCreditContract,
  type SaveProfileResult,
  type ShippingOriginInput,
  validateLegalNotice,
  validatePage,
  validateShippingOrigin,
  validateYamatoCreditContract,
  type YamatoCreditContractInput,
} from "@/modules/producer";

import {
  type LegalNoticeFormState,
  type PageFormState,
  PROFILE_PATH,
  type ProfileResult,
  type ShippingOriginFormState,
  type YamatoCreditContractFormState,
} from "./state";

// 生産者の情報の画面(SCR-039)の入口。入力を確かめ、モジュールを呼ぶだけにする(SYS-050)。
// 状態を変える操作は、送り元を確かめる Server Actions で受ける(AUTH-002)。
// ログインを終えた、役割が外れていない生産者かは、書き込みのデータベースの関数が、その人のログインの状態で確かめる
// (AUTH-030、AUTH-039)。ログインしていないときと、生産者でないときは、このページを開き直し、ページの確かめ
// (requireProducer)に、行き先(ログインのページ、2段階認証の確認、ページがないことの表示)を任せる。
// 保存できたときも、このページを開き直し、結果を示す。

export async function saveLegalNoticeAction(
  _previous: LegalNoticeFormState,
  formData: FormData,
): Promise<LegalNoticeFormState> {
  const input: LegalNoticeInput = {
    sellerType: text(formData.get("sellerType")),
    sellerName: text(formData.get("sellerName")),
    representativeName: text(formData.get("representativeName")),
    postalCode: text(formData.get("postalCode")),
    prefectureCode: text(formData.get("prefectureCode")),
    addressLine: text(formData.get("addressLine")),
    building: text(formData.get("building")),
    phone: text(formData.get("phone")),
  };
  const accessToken = await accessTokenOrReopen();
  const validation = validateLegalNotice(input);
  if (!validation.ok) {
    return { status: "invalid", errors: validation.errors, input };
  }
  return finish(
    await saveProducerLegalNotice(accessToken, validation.value),
    "legal_notice_saved",
    input,
  );
}

export async function savePageAction(
  _previous: PageFormState,
  formData: FormData,
): Promise<PageFormState> {
  const input: PageInput = {
    displayName: text(formData.get("displayName")),
    introduction: text(formData.get("introduction")),
  };
  const accessToken = await accessTokenOrReopen();
  const validation = validatePage(input);
  if (!validation.ok) {
    return { status: "invalid", errors: validation.errors, input };
  }
  return finish(
    await saveProducerPage(accessToken, validation.value),
    "page_saved",
    input,
  );
}

export async function saveShippingOriginAction(
  _previous: ShippingOriginFormState,
  formData: FormData,
): Promise<ShippingOriginFormState> {
  const input: ShippingOriginInput = {
    prefectureCode: text(formData.get("prefectureCode")),
  };
  const accessToken = await accessTokenOrReopen();
  const validation = validateShippingOrigin(input);
  if (!validation.ok) {
    return { status: "invalid", errors: validation.errors, input };
  }
  return finish(
    await saveProducerShippingOrigin(accessToken, validation.value),
    "shipping_origin_saved",
    input,
  );
}

export async function saveYamatoCreditContractAction(
  _previous: YamatoCreditContractFormState,
  formData: FormData,
): Promise<YamatoCreditContractFormState> {
  const input: YamatoCreditContractInput = {
    hasContract: text(formData.get("hasContract")),
  };
  const accessToken = await accessTokenOrReopen();
  const validation = validateYamatoCreditContract(input);
  if (!validation.ok) {
    return { status: "invalid", errors: validation.errors, input };
  }
  return finish(
    await saveProducerYamatoCreditContract(accessToken, validation.value),
    "yamato_credit_contract_saved",
    input,
  );
}

async function accessTokenOrReopen(): Promise<string> {
  const member = await getLoggedInMember();
  if (!member) {
    redirect(PROFILE_PATH);
  }
  return member.accessToken;
}

// saved のときは、結果を示すページへ移る。not_producer のときは、ページを開き直す(上の注記)。
// invalid は、Next.js の確かめを通ったあとでは起きない(データベースの決まりと同じ確かめをしているため)。
// 起きたときは、入力を消さずに、誤りとしてフォームに戻す(項目は分からないため、項目ごとの誤りは付けない)。
function finish<Input>(
  result: SaveProfileResult,
  saved: ProfileResult,
  input: Input,
): { status: "invalid"; errors: Record<never, never>; input: Input } {
  switch (result) {
    case "saved":
      redirect(`${PROFILE_PATH}?result=${saved}`);
    case "not_producer":
      redirect(PROFILE_PATH);
    case "invalid":
      return { status: "invalid", errors: {}, input };
  }
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
