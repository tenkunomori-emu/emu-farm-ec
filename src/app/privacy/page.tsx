import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "プライバシーポリシー",
};

// プライバシーポリシー(SCR-015)。会員の登録の申し込み(SCR-022)と、購入手続きから開く(FR-212)。
// 本文は、Issue #167 で書く。
export default function PrivacyPage() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">プライバシーポリシー</h1>
      <p className="mt-6">本文は、準備中です。</p>
    </main>
  );
}
