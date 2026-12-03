import type { Metadata } from "next";
import { Suspense } from "react";

import { requireLoggedInMemberId } from "@/lib/current-member";

import { AccountNav } from "../account-nav";
import { submitLogout } from "../actions";

export const metadata: Metadata = {
  title: "注文の履歴",
};

const path = "/account/orders";

// 注文の履歴(SCR-029)。購入者の画面の最初のページで、ログインのあとに移る(画面遷移図)。
// ログインしていない人は、ログインのページへ移る。
// 注文の一覧は、注文の機能で作る。それまでは、会員の注文はないため、注文がないことを示す。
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
  await requireLoggedInMemberId(path);
  return (
    <>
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
