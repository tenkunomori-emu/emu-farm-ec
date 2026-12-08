import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { requireLoggedInMember } from "@/lib/current-member";
import { isActiveProducerMember } from "@/modules/producer";

import { AccountNav } from "../account-nav";
import { submitLogout } from "../actions";

export const metadata: Metadata = {
  title: "注文の履歴",
};

const path = "/account/orders";

// 注文の履歴(SCR-029)。購入者の画面の最初のページで、ログインのあとに移る(画面遷移図)。
// ログインしていない人は、ログインのページへ移る。
// 注文の一覧は、注文の機能で作る。それまでは、会員の注文はないため、注文がないことを示す。
// 生産者の役割がある会員には、生産者の画面へのリンクを示す(FR-148)。見出しでは、ログインしているかを確かめないため
// ((shop)/layout.tsx)、リンクは、ログインのあとに最初に移るこのページに置く。役割は、求めのたびにデータベースで確かめる(AUTH-030)。
export default function OrdersPage() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">注文の履歴</h1>
      <AccountNav current={path} />
      {/* ログインの状態は、求めのたびに確かめるため、Suspense の中で読む(Next.js の Cache Components) */}
      <Suspense>
        <Orders />
      </Suspense>
    </main>
  );
}

async function Orders() {
  const { accessToken } = await requireLoggedInMember(path);
  const isProducer = await isActiveProducerMember(accessToken);
  return (
    <>
      {isProducer && (
        <p className="mt-6">
          <Link
            href="/producer"
            className="font-semibold text-blue-700 underline"
          >
            生産者の画面へ
          </Link>
        </p>
      )}
      <p className="mt-6">注文はありません。</p>
      <form action={submitLogout} className="mt-10">
        <button
          type="submit"
          className="w-full rounded border border-gray-400 px-4 py-3 font-semibold"
        >
          ログアウトする
        </button>
      </form>
    </>
  );
}
