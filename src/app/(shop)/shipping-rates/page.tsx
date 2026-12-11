import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import {
  COOL_SIZES,
  getShippingRateTable,
  prefecturesOfShippingRegion,
  SHIPPING_REGIONS,
  SHIPPING_SIZES,
  shippingRateRowsFromOrigin,
} from "@/modules/product";

export const metadata: Metadata = {
  title: "運賃表",
};

// 運賃表(SCR-012)。だれでも開ける。サイトの運賃表(FR-029)を、いつ確かめた運賃かとともに示す(FR-030)。
// 生産者ごとの掛売り契約の有無は示さない(議事録_2026_1211)。同じ都道府県あての額が生産者によって違うことだけを書き、
// 実際の送料は、商品ページと購入手続きの画面で示す。
export default function ShippingRatesPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">運賃表</h1>
      {/* 管理者が取り込んだ運賃をすぐ示すため、求めのたびに読む。Suspense の中で読む(Next.js の Cache Components) */}
      <Suspense>
        <ShippingRates />
      </Suspense>
    </main>
  );
}

async function ShippingRates() {
  // ビルドのときに運賃表を読んでページを作らず、求めのたびに読むことを示す。
  await connection();
  const table = await getShippingRateTable();
  return (
    <>
      <p className="mt-4">
        いつ確かめた運賃か: {formatCheckedOn(table.checkedOn)}
      </p>

      <section aria-labelledby="about-heading" className="mt-8">
        <h2 id="about-heading" className="text-xl font-semibold">
          この運賃表について
        </h2>
        <div className="mt-4 space-y-2">
          <p>
            ヤマト運輸の宅急便の基本料金(現金でのお支払いの額)です。額は、消費税を含む円です。
          </p>
          <p>
            送料の決め方が「地域別」の商品の送料は、生産者の発送元の都道府県が入る地域、送り先の都道府県が入る地域、商品のサイズで、この表から決まります。クール宅急便の商品は、クール宅急便の料金を足します。
          </p>
          <p>送料無料と全国一律の商品の送料は、商品ページに示す額です。</p>
          <p>
            同じ都道府県に送るときは、生産者によって、同一都道府県内運賃か通常の運賃になります。実際の送料は、商品ページと購入手続きの画面で示します。
          </p>
        </div>
      </section>

      <section aria-labelledby="regions-heading" className="mt-10">
        <h2 id="regions-heading" className="text-xl font-semibold">
          地域と都道府県
        </h2>
        <dl className="mt-4 space-y-2">
          {SHIPPING_REGIONS.map((region) => (
            <div key={region}>
              <dt className="inline font-semibold">{region}: </dt>
              <dd className="inline">
                {prefecturesOfShippingRegion(region).join("、")}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="rates-heading" className="mt-10">
        <h2 id="rates-heading" className="text-xl font-semibold">
          宅急便の運賃
        </h2>
        <p className="mt-4">発送元の地域を選んでください。</p>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          {SHIPPING_REGIONS.map((region, index) => (
            <li key={region}>
              <a
                href={`#from-${index + 1}`}
                className="text-blue-700 underline"
              >
                {region}
              </a>
            </li>
          ))}
        </ul>
        {SHIPPING_REGIONS.map((region, originIndex) => (
          <section
            key={region}
            id={`from-${originIndex + 1}`}
            aria-labelledby={`from-${originIndex + 1}-heading`}
            className="mt-8"
          >
            <h3
              id={`from-${originIndex + 1}-heading`}
              className="text-lg font-semibold"
            >
              {region}から送るとき
            </h3>
            {/* スマートフォンの幅に収まらないときは、表だけを横にスクロールする(SCR-001) */}
            <div className="mt-2 overflow-x-auto">
              <table className="text-right text-sm whitespace-nowrap">
                <thead>
                  <tr>
                    <th scope="col" className="px-2 text-left">
                      送り先
                    </th>
                    {SHIPPING_SIZES.map((size) => (
                      <th key={size} scope="col" className="px-2">
                        {size}サイズ
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shippingRateRowsFromOrigin(table.content, originIndex).map(
                    (row) => (
                      <tr key={row.destination} className="border-t">
                        <th scope="row" className="px-2 text-left">
                          {row.destination}
                        </th>
                        {row.amounts.map((amount, sizeIndex) => (
                          <td key={SHIPPING_SIZES[sizeIndex]} className="px-2">
                            {formatYen(amount)}
                          </td>
                        ))}
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </section>

      <section aria-labelledby="cool-heading" className="mt-10">
        <h2 id="cool-heading" className="text-xl font-semibold">
          クール宅急便の料金
        </h2>
        <p className="mt-4">
          宅急便の運賃に足す額です。クール宅急便は、120サイズまでです。
        </p>
        <table className="mt-2 text-right text-sm">
          <thead>
            <tr>
              <th scope="col" className="px-2 text-left">
                サイズ
              </th>
              <th scope="col" className="px-2">
                料金
              </th>
            </tr>
          </thead>
          <tbody>
            {COOL_SIZES.map((size, index) => (
              <tr key={size} className="border-t">
                <th scope="row" className="px-2 text-left">
                  {size}サイズ
                </th>
                <td className="px-2">
                  {formatYen(table.content.coolFees[index])}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

function formatYen(amount: number): string {
  return `${amount.toLocaleString("ja-JP")}円`;
}

// 確かめた日(YYYY-MM-DD)を、「2026年12月11日」の形で示す。日付だけの値のため、時差でずれないよう UTC で読む。
const checkedOnFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "UTC",
  dateStyle: "long",
});

function formatCheckedOn(value: string): string {
  return checkedOnFormat.format(new Date(`${value}T00:00:00Z`));
}
