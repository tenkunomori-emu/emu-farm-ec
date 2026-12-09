import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { getPublicProducerProfile } from "@/modules/producer";

import { legalNoticePath } from "./paths";

export const metadata: Metadata = {
  title: "生産者のページ",
};

// 生産者のページ(SCR-010)。だれでも開ける(FR-210)。生産者が登録した表示名と紹介文を示し(FR-014)、
// 特定商取引法に基づく表記のページへのリンクを置く(FR-013)。表示名をまだ入れていない生産者のページも開ける
// (Stripe のアカウントのウェブサイトの項目に、この URL を入れているため)。役割が外れた生産者と、記録にない生産者は、
// 見つからないと示す(FR-163)。生産者の商品の一覧は、「商品の一覧と商品ページ」で足す。
export default function ProducerPage({
  params,
}: PageProps<"/producers/[producerId]">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      {/* 生産者の情報は、求めのたびに読むため、Suspense の中で読む(Next.js の Cache Components) */}
      <Suspense>
        <Producer params={params} />
      </Suspense>
    </main>
  );
}

async function Producer({
  params,
}: Pick<PageProps<"/producers/[producerId]">, "params">) {
  const { producerId } = await params;
  const profile = await getPublicProducerProfile(producerId);
  if (!profile) {
    notFound();
  }
  return (
    <>
      <h1 className="text-2xl font-semibold">
        {profile.displayName ?? "準備中の生産者"}
      </h1>
      {profile.displayName === null && (
        <p className="mt-6">この生産者のページは、準備中です。</p>
      )}
      {profile.introduction && (
        <p className="mt-6 whitespace-pre-wrap">{profile.introduction}</p>
      )}
      <p className="mt-8">
        <Link
          href={legalNoticePath(profile.producerId)}
          className="text-blue-700 underline"
        >
          特定商取引法に基づく表記
        </Link>
      </p>
    </>
  );
}
