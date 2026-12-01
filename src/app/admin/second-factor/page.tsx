import type { Metadata } from "next";
import { Suspense } from "react";

import { requirePendingAdmin } from "@/lib/current-admin";

import { AdminLogoutButton } from "../logout-button";

export const metadata: Metadata = {
  title: "2段階認証の確認",
  robots: { index: false, follow: false },
};

// 2段階認証の確認(SCR-025)の仮のページ。管理者のログインで、パスワードを確かめたあとに移る(AUTH-023)。
// 2段階認証は、次の「2段階認証」の Issue で作り、このページを本物に置き換える。それまでは、2段階目を終えられないため、
// 管理者は、管理者の画面(SCR-046)を開けない(AUTH-013)。ログインの途中の管理者だけが開け、ほかの人は移す。
export default function AdminSecondFactorPage() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">2段階認証の確認</h1>
      {/* ログインの状態は、求めのたびに確かめるため、Suspense の中で読む(Next.js の Cache Components) */}
      <Suspense>
        <PendingNotice />
      </Suspense>
    </main>
  );
}

async function PendingNotice() {
  await requirePendingAdmin();
  return (
    <>
      <p className="mt-6">
        管理者の画面を使うには、2段階認証が必要です。2段階認証は、まだ使えません。
      </p>
      <AdminLogoutButton />
    </>
  );
}
