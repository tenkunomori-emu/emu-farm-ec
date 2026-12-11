import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { type ReactNode, Suspense } from "react";

import { formatAddress } from "@/lib/japanese-address";
import { getPublicProducerProfile, type LegalNotice } from "@/modules/producer";

import { SHIPPING_RATES_PATH } from "../../../shipping-rates/paths";
import { producerPagePath } from "../paths";

export const metadata: Metadata = {
  title: "特定商取引法に基づく表記",
};

// 特定商取引法に基づく表記(生産者ごと)(SCR-011)。だれでも開ける。生産者が登録した表記(FR-012)と、
// サイトで共通の項目を示す(FR-013)。役割が外れた生産者と、記録にない生産者は、見つからないと示す(FR-163)。
// 役割が外れた生産者の表記を注文の画面から開くこと(FR-164、FR-166)は、「注文と仮押さえ」で作る。
export default function LegalNoticePage({
  params,
}: PageProps<"/producers/[producerId]/legal-notice">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">特定商取引法に基づく表記</h1>
      {/* 生産者の情報は、求めのたびに読むため、Suspense の中で読む(Next.js の Cache Components) */}
      <Suspense>
        <Notice params={params} />
      </Suspense>
    </main>
  );
}

async function Notice({
  params,
}: Pick<PageProps<"/producers/[producerId]/legal-notice">, "params">) {
  const { producerId } = await params;
  const profile = await getPublicProducerProfile(producerId);
  if (!profile) {
    notFound();
  }
  return (
    <>
      <p className="mt-4">
        <Link
          href={producerPagePath(profile.producerId)}
          className="text-blue-700 underline"
        >
          {profile.displayName ?? "生産者のページ"}に戻る
        </Link>
      </p>
      <section aria-labelledby="seller-heading" className="mt-8">
        <h2 id="seller-heading" className="text-xl font-semibold">
          販売事業者
        </h2>
        {profile.legalNotice ? (
          <SellerList notice={profile.legalNotice} />
        ) : (
          <p className="mt-4">
            この生産者は、まだ表記を登録していません。表記を登録するまで、商品は出品されません。
          </p>
        )}
      </section>
      <section aria-labelledby="terms-heading" className="mt-10">
        <h2 id="terms-heading" className="text-xl font-semibold">
          販売の条件
        </h2>
        <dl className="mt-4 space-y-4">
          {SITE_TERMS.map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-gray-600">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}

function SellerList({ notice }: { notice: LegalNotice }) {
  const rows: [string, string][] = [
    ["販売事業者の氏名(名称)", notice.sellerName],
    ...(notice.representativeName
      ? ([
          ["代表者または通信販売の業務の責任者", notice.representativeName],
        ] as [string, string][])
      : []),
    ["住所", formatAddress(notice)],
    ["電話番号", notice.phone],
  ];
  return (
    <dl className="mt-4 space-y-4">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt className="text-sm text-gray-600">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

// サイトで共通の項目(FR-013)。支払い方法は FR-044、支払いの時期は FR-047、FR-054、引渡時期は FR-281、送料は FR-024、FR-287、運賃表は FR-030。
const SITE_TERMS: [string, ReactNode][] = [
  ["販売価格", "商品ページに、消費税を含む価格で示します。"],
  [
    "送料",
    <>
      商品ページに、金額で示します。商品ごとに、送料無料、全国一律、発送元と送り先の都道府県で決まる額のどれかです。発送元と送り先の都道府県で決まる額は、
      <Link href={SHIPPING_RATES_PATH} className="text-blue-700 underline">
        運賃表
      </Link>
      のとおりです。
    </>,
  ],
  [
    "支払いの方法",
    "カード(Visa、Mastercard、American Express)、Apple Pay、Google Pay",
  ],
  [
    "支払いの時期",
    "注文のときに、代金の分をカードの利用枠で押さえ、生産者が商品を発送する前に、代金が確定します。",
  ],
  ["引渡時期", "商品ごとに、商品ページに示します。"],
  [
    "返品と取り消し",
    <>
      <Link href="/terms" className="text-blue-700 underline">
        利用規約
      </Link>
      のとおりです。
    </>,
  ],
];
