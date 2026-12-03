import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import {
  listMemberAddresses,
  MEMBER_ADDRESS_LIMIT,
  type MemberAddress,
  PREFECTURES,
} from "@/modules/account";

import { AccountNav } from "../account-nav";
import { memberAccessToken } from "./access-token";
import { deleteAddress, setDefaultAddress } from "./actions";
import { ADDRESS_RESULTS, ADDRESSES_PATH } from "./state";

export const metadata: Metadata = {
  title: "送り先の住所",
};

// 送り先の住所(SCR-030)。保存した送り先の一覧、いつもの送り先にする操作、削除(FR-153、FR-154)。
// 追加と更新は、/account/addresses/new と /account/addresses/<id> のフォームで行う。
export default function AddressesPage({
  searchParams,
}: PageProps<"/account/addresses">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">送り先の住所</h1>
      <AccountNav current={ADDRESSES_PATH} />
      {/* ログインの状態は、求めのたびに確かめるため、Suspense の中で読む(Next.js の Cache Components) */}
      <Suspense>
        <Addresses searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Addresses({
  searchParams,
}: Pick<PageProps<"/account/addresses">, "searchParams">) {
  const accessToken = await memberAccessToken(ADDRESSES_PATH);
  const addresses = (await listMemberAddresses(accessToken)) ?? [];
  const { result } = await searchParams;
  const message =
    typeof result === "string" && Object.hasOwn(ADDRESS_RESULTS, result)
      ? ADDRESS_RESULTS[result as keyof typeof ADDRESS_RESULTS]
      : null;

  return (
    <>
      {message && (
        <p
          role="status"
          className="mt-6 rounded border border-gray-300 bg-gray-50 p-3"
        >
          {message}
        </p>
      )}
      {addresses.length === 0 ? (
        <p className="mt-6">保存した送り先はありません。</p>
      ) : (
        <ul className="mt-6 space-y-4">
          {addresses.map((address) => (
            <AddressItem key={address.id} address={address} />
          ))}
        </ul>
      )}
      {addresses.length < MEMBER_ADDRESS_LIMIT ? (
        <p className="mt-6">
          <Link
            href={`${ADDRESSES_PATH}/new`}
            className="text-blue-700 underline"
          >
            送り先を追加する
          </Link>
        </p>
      ) : (
        <p className="mt-6 text-sm text-gray-600">
          保存できるのは{MEMBER_ADDRESS_LIMIT}
          件までです。追加するときは、使わない送り先を消してください。
        </p>
      )}
    </>
  );
}

function AddressItem({ address }: { address: MemberAddress }) {
  const headingId = `address-item-${address.id}`;
  return (
    <li
      aria-labelledby={headingId}
      className="rounded border border-gray-300 p-4"
    >
      <p id={headingId} className="font-semibold">
        {address.recipientName}
        {address.isDefault && (
          <span className="ml-2 rounded bg-gray-900 px-2 py-0.5 text-xs text-white">
            いつもの送り先
          </span>
        )}
      </p>
      <p className="mt-1 text-sm">
        〒{address.postalCode.slice(0, 3)}-{address.postalCode.slice(3)}
        <br />
        {PREFECTURES[address.prefectureCode - 1]}
        {address.addressLine}
        {address.building && (
          <>
            <br />
            {address.building}
          </>
        )}
        <br />
        電話 {address.phone}
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <Link
          href={`${ADDRESSES_PATH}/${address.id}`}
          className="text-blue-700 underline"
        >
          更新する
        </Link>
        {!address.isDefault && (
          <form action={setDefaultAddress}>
            <input type="hidden" name="addressId" value={address.id} />
            <button type="submit" className="text-blue-700 underline">
              いつもの送り先にする
            </button>
          </form>
        )}
        <form action={deleteAddress}>
          <input type="hidden" name="addressId" value={address.id} />
          <button type="submit" className="text-red-700 underline">
            消す
          </button>
        </form>
      </div>
    </li>
  );
}
