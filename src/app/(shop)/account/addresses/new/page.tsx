import type { Metadata } from "next";
import { Suspense } from "react";

import { listMemberAddresses } from "@/modules/account";

import { memberAccessToken } from "../access-token";
import { AddressForm } from "../address-form";
import { addressFormLimits } from "../form-limits";
import { ADDRESSES_PATH } from "../state";

export const metadata: Metadata = {
  title: "送り先を追加する",
};

const path = `${ADDRESSES_PATH}/new`;

// 送り先の住所(SCR-030)の追加。最初の1つのときだけ、「いつもの送り先にする」に、はじめからチェックを入れる。
export default function NewAddressPage() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">送り先を追加する</h1>
      <Suspense>
        <NewAddress />
      </Suspense>
    </main>
  );
}

async function NewAddress() {
  const accessToken = await memberAccessToken(path);
  const addresses = (await listMemberAddresses(accessToken)) ?? [];
  const initial = {
    recipientName: "",
    postalCode: "",
    prefectureCode: "",
    addressLine: "",
    building: "",
    phone: "",
    makeDefault: addresses.length === 0,
  };
  // Next.js は、前に開いたページを見えない状態で残し、フォームの状態(useState)も残す。
  // 最初の値が変わったときに、フォームを作り直すため、最初の値を key にする。
  return (
    <AddressForm
      key={JSON.stringify(initial)}
      addressId={null}
      submitLabel="保存する"
      limits={addressFormLimits}
      initial={initial}
    />
  );
}
