import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "利用規約",
};

// 利用規約(購入者向け)(SCR-013)。会員の登録の申し込み(SCR-022)と、購入手続きから開く(FR-212、FR-074)。
// 本文は、Issue #167 で書く。
export default function TermsPage() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">利用規約</h1>
      <p className="mt-6">本文は、準備中です。</p>
    </main>
  );
}
