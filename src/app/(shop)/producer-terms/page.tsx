import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "利用規約(生産者向け)",
};

// 利用規約(生産者向け)(SCR-014)。生産者の招待を受ける画面(SCR-032)と、ページの下のリンクから開く(FR-002)。
// 本文は、Issue #167 で書く。
export default function ProducerTermsPage() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">利用規約(生産者向け)</h1>
      <p className="mt-6">本文は、準備中です。</p>
    </main>
  );
}
