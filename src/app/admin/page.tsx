import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { requireSignedInAdmin } from "@/lib/current-admin";
import { SECOND_FACTOR_METHODS_PATH } from "@/modules/account";

import { AdminLogoutButton } from "./logout-button";
import { PRODUCERS_PATH } from "./producers/state";
import { SHIPPING_RATES_ADMIN_PATH } from "./shipping-rates/state";

export const metadata: Metadata = {
  title: "管理者の画面",
  robots: { index: false, follow: false },
};

// 管理者の画面の最初の画面(SCR-046)の枠。中身(まだ確かめていないもの)は、「管理者の機能の残り」で作る。
// 2段階目を終えた管理者だけが開ける(AUTH-008、AUTH-013)。ログインの途中の管理者は、2段階認証の確認へ、
// 会員とログインしていない人は、管理者の入口へ移す。
export default function AdminHomePage() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">管理者の画面</h1>
      {/* ログインの状態は、求めのたびに確かめるため、Suspense の中で読む(Next.js の Cache Components) */}
      <Suspense>
        <AdminHome />
      </Suspense>
    </main>
  );
}

async function AdminHome() {
  await requireSignedInAdmin();
  return (
    <>
      {/* 生産者の一覧(SCR-047)へ移る(基本設計書の画面遷移の図) */}
      <Link href={PRODUCERS_PATH} className="mt-6 block underline">
        生産者の一覧
      </Link>
      {/* 運賃表の取り込み(SCR-050)へ移る(基本設計書の画面遷移の図) */}
      <Link href={SHIPPING_RATES_ADMIN_PATH} className="mt-6 block underline">
        運賃表の取り込み
      </Link>
      {/* 2段階認証の手段の追加と削除(SCR-028)へ移る(基本設計書の画面遷移の図) */}
      <Link href={SECOND_FACTOR_METHODS_PATH} className="mt-6 block underline">
        2段階認証の手段
      </Link>
      <AdminLogoutButton />
    </>
  );
}
