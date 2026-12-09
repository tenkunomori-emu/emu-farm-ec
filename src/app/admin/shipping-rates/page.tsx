import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PREFECTURES } from "@/lib/japanese-address";
import { ADMIN_HOME_PATH } from "@/modules/account";
import {
  getShippingTable,
  SHIPPING_NAME_MAX_LENGTH,
  SHIPPING_RATE_MAX,
  SHIPPING_SORT_ORDER_MAX,
  type ShippingBoxSize,
  type ShippingTable,
  type ShippingZone,
} from "@/modules/product";

import { adminAccessToken } from "../access-token";
import {
  submitShippingBoxSize,
  submitShippingBoxSizeDeletion,
  submitShippingRates,
  submitShippingZone,
  submitShippingZoneDeletion,
  submitShippingZonePrefectures,
} from "./actions";
import {
  isShippingRatesError,
  SHIPPING_RATES_RESULTS,
  type ShippingRatesResult,
} from "./state";

export const metadata: Metadata = {
  title: "運賃表の管理",
  robots: { index: false, follow: false },
};

// 運賃表の管理(SCR-050)。管理者が、地域と都道府県、箱のサイズ、送料を登録し、更新する(FR-029)。
// 2段階目を終えた管理者(オーナーとスタッフ)だけが開ける(AUTH-008、AUTH-013)。
// 入力の形(文字の数、数の範囲)は、ブラウザでも確かめる。送ったあとの誤りでは、入れた値を戻さないためである。
// 形の確かめは、モジュールとデータベースでも行う。
export default function ShippingRatesAdminPage({
  searchParams,
}: PageProps<"/admin/shipping-rates">) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">運賃表の管理</h1>
      <p className="mt-4">
        <Link href={ADMIN_HOME_PATH} className="text-blue-700 underline">
          管理者の画面に戻る
        </Link>
      </p>
      {/* ログインの状態は、求めのたびに確かめるため、Suspense の中で読む(Next.js の Cache Components) */}
      <Suspense>
        <ShippingRatesAdmin searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function ShippingRatesAdmin({
  searchParams,
}: Pick<PageProps<"/admin/shipping-rates">, "searchParams">) {
  await adminAccessToken();
  const table = await getShippingTable();
  const { result } = await searchParams;
  const shown =
    typeof result === "string" && Object.hasOwn(SHIPPING_RATES_RESULTS, result)
      ? (result as ShippingRatesResult)
      : null;

  return (
    <>
      {shown &&
        (isShippingRatesError(shown) ? (
          <p role="alert" className="mt-6 rounded bg-red-50 p-3 text-red-800">
            {SHIPPING_RATES_RESULTS[shown]}
          </p>
        ) : (
          <p role="status" className="mt-6 rounded bg-green-50 p-3">
            {SHIPPING_RATES_RESULTS[shown]}
          </p>
        ))}
      <p className="mt-6 text-sm text-gray-600">
        送料は、商品の箱のサイズ、生産者の発送元の都道府県が入る地域、送り先の都道府県が入る地域で決まります。
        送料を入れていない組み合わせと、どの地域にも入っていない都道府県には、注文を受け付けません。
        運賃表を変えても、すでにある注文の送料は変わりません。
        保存するたびに、画面を読み込んだあとに運賃表が変わっていないかを確かめます。ほかの画面で変わっていたときは、保存しません。
      </p>
      <ZonesSection zones={table.zones} revision={table.revision} />
      <PrefecturesSection table={table} />
      <BoxSizesSection boxSizes={table.boxSizes} revision={table.revision} />
      <RatesSection table={table} />
    </>
  );
}

const inputClass = "mt-1 w-full rounded border border-gray-400 px-3 py-2";
const primaryButtonClass =
  "rounded bg-gray-900 px-4 py-2 font-semibold text-white";
const secondaryButtonClass = "rounded border border-gray-400 px-4 py-2";

// 名前と並び順の入力欄。地域と箱のサイズで使う。
function ItemFields({
  idPrefix,
  nameLabel,
  name,
  sortOrder,
}: {
  idPrefix: string;
  nameLabel: string;
  name: string;
  sortOrder: string;
}) {
  return (
    <div className="flex gap-3">
      <div className="flex-1">
        <label htmlFor={`${idPrefix}-name`} className="block font-semibold">
          {nameLabel}
        </label>
        <input
          id={`${idPrefix}-name`}
          name="name"
          type="text"
          required
          maxLength={SHIPPING_NAME_MAX_LENGTH}
          autoComplete="off"
          defaultValue={name}
          className={inputClass}
        />
      </div>
      <div className="w-24">
        <label htmlFor={`${idPrefix}-sort`} className="block font-semibold">
          並び順
        </label>
        <input
          id={`${idPrefix}-sort`}
          name="sortOrder"
          type="number"
          inputMode="numeric"
          required
          min={0}
          max={SHIPPING_SORT_ORDER_MAX}
          step={1}
          defaultValue={sortOrder}
          className={inputClass}
        />
      </div>
    </div>
  );
}

function ZonesSection({
  zones,
  revision,
}: {
  zones: ShippingZone[];
  revision: string;
}) {
  return (
    <section aria-labelledby="zones-heading" className="mt-10">
      <h2 id="zones-heading" className="text-xl font-semibold">
        地域
      </h2>
      <p className="mt-2 text-sm text-gray-600">
        並び順の小さい地域から並べます。都道府県が入っている地域は、消せません。地域を消すと、その地域の送料も消えます。
      </p>
      {zones.length === 0 && <p className="mt-4">地域は、まだありません。</p>}
      <ul className="mt-4 space-y-4">
        {zones.map((zone) => (
          <li key={zone.id} className="rounded border border-gray-300 p-3">
            <form action={submitShippingZone} className="space-y-3">
              <input type="hidden" name="id" value={zone.id} />
              <input type="hidden" name="revision" value={revision} />
              <ItemFields
                idPrefix={`zone-${zone.id}`}
                nameLabel="地域の名前"
                name={zone.name}
                sortOrder={String(zone.sortOrder)}
              />
              <button type="submit" className={secondaryButtonClass}>
                {zone.name}を保存する
              </button>
            </form>
            <form action={submitShippingZoneDeletion} className="mt-3">
              <input type="hidden" name="id" value={zone.id} />
              <input type="hidden" name="revision" value={revision} />
              <button type="submit" className="text-red-700 underline">
                {zone.name}を消す
              </button>
            </form>
          </li>
        ))}
      </ul>
      <form
        action={submitShippingZone}
        className="mt-6 space-y-3"
        aria-labelledby="zone-new-heading"
      >
        <input type="hidden" name="revision" value={revision} />
        <h3 id="zone-new-heading" className="font-semibold">
          地域を足す
        </h3>
        <ItemFields
          idPrefix="zone-new"
          nameLabel="新しい地域の名前"
          name=""
          sortOrder=""
        />
        <button type="submit" className={primaryButtonClass}>
          地域を足す
        </button>
      </form>
    </section>
  );
}

function PrefecturesSection({ table }: { table: ShippingTable }) {
  const zoneOf = new Map<number, string>();
  for (const zone of table.zones) {
    for (const code of zone.prefectureCodes) {
      zoneOf.set(code, zone.id);
    }
  }
  return (
    <section aria-labelledby="prefectures-heading" className="mt-10">
      <h2 id="prefectures-heading" className="text-xl font-semibold">
        都道府県が入る地域
      </h2>
      {table.zones.length === 0 ? (
        <p className="mt-4">先に、地域を足してください。</p>
      ) : (
        <>
          {table.unassignedPrefectureCodes.length > 0 && (
            <div className="mt-4 rounded bg-yellow-50 p-3">
              <p className="font-semibold">
                どの地域にも入っていない都道府県(注文を受け付けません)
              </p>
              <p className="mt-1" data-testid="unassigned-prefectures">
                {table.unassignedPrefectureCodes
                  .map((code) => PREFECTURES[code - 1])
                  .join("、")}
              </p>
            </div>
          )}
          <form action={submitShippingZonePrefectures} className="mt-4">
            <input type="hidden" name="revision" value={table.revision} />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {PREFECTURES.map((name, index) => {
                const code = index + 1;
                return (
                  <div key={code}>
                    <label
                      htmlFor={`prefecture-zone-${code}`}
                      className="block text-sm font-semibold"
                    >
                      {name}
                    </label>
                    <select
                      id={`prefecture-zone-${code}`}
                      name={`zone-${code}`}
                      defaultValue={zoneOf.get(code) ?? ""}
                      className={inputClass}
                    >
                      <option value="">入れない</option>
                      {table.zones.map((zone) => (
                        <option key={zone.id} value={zone.id}>
                          {zone.name}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
            <button type="submit" className={`mt-4 ${primaryButtonClass}`}>
              都道府県の地域を保存する
            </button>
          </form>
        </>
      )}
    </section>
  );
}

function BoxSizesSection({
  boxSizes,
  revision,
}: {
  boxSizes: ShippingBoxSize[];
  revision: string;
}) {
  return (
    <section aria-labelledby="box-sizes-heading" className="mt-10">
      <h2 id="box-sizes-heading" className="text-xl font-semibold">
        箱のサイズ
      </h2>
      <p className="mt-2 text-sm text-gray-600">
        生産者は、商品ごとに、ここにある箱のサイズから1つを選びます。送料が入っている箱のサイズは、消せません。
      </p>
      {boxSizes.length === 0 && (
        <p className="mt-4">箱のサイズは、まだありません。</p>
      )}
      <ul className="mt-4 space-y-4">
        {boxSizes.map((boxSize) => (
          <li key={boxSize.id} className="rounded border border-gray-300 p-3">
            <form action={submitShippingBoxSize} className="space-y-3">
              <input type="hidden" name="id" value={boxSize.id} />
              <input type="hidden" name="revision" value={revision} />
              <ItemFields
                idPrefix={`box-size-${boxSize.id}`}
                nameLabel="箱のサイズの名前"
                name={boxSize.name}
                sortOrder={String(boxSize.sortOrder)}
              />
              <button type="submit" className={secondaryButtonClass}>
                {boxSize.name}を保存する
              </button>
            </form>
            <form action={submitShippingBoxSizeDeletion} className="mt-3">
              <input type="hidden" name="id" value={boxSize.id} />
              <input type="hidden" name="revision" value={revision} />
              <button type="submit" className="text-red-700 underline">
                {boxSize.name}を消す
              </button>
            </form>
          </li>
        ))}
      </ul>
      <form
        action={submitShippingBoxSize}
        className="mt-6 space-y-3"
        aria-labelledby="box-size-new-heading"
      >
        <input type="hidden" name="revision" value={revision} />
        <h3 id="box-size-new-heading" className="font-semibold">
          箱のサイズを足す
        </h3>
        <ItemFields
          idPrefix="box-size-new"
          nameLabel="新しい箱のサイズの名前"
          name=""
          sortOrder=""
        />
        <button type="submit" className={primaryButtonClass}>
          箱のサイズを足す
        </button>
      </form>
    </section>
  );
}

function RatesSection({ table }: { table: ShippingTable }) {
  const amountOf = new Map<string, number>();
  for (const rate of table.rates) {
    amountOf.set(
      `${rate.boxSizeId}:${rate.fromZoneId}:${rate.toZoneId}`,
      rate.amount,
    );
  }
  return (
    <section aria-labelledby="rates-heading" className="mt-10">
      <h2 id="rates-heading" className="text-xl font-semibold">
        送料
      </h2>
      <p className="mt-2 text-sm text-gray-600">
        税込みの額を、0〜{SHIPPING_RATE_MAX}
        の整数(円)で入れます。0は、送料がかからないことを表します。空のままの組み合わせには、注文を受け付けません。
        箱のサイズごとに保存します。
      </p>
      {table.zones.length === 0 || table.boxSizes.length === 0 ? (
        <p className="mt-4">先に、地域と箱のサイズを足してください。</p>
      ) : (
        table.boxSizes.map((boxSize) => (
          <form
            key={boxSize.id}
            action={submitShippingRates}
            className="mt-6"
            aria-labelledby={`rates-${boxSize.id}-heading`}
          >
            <input type="hidden" name="boxSizeId" value={boxSize.id} />
            <input type="hidden" name="revision" value={table.revision} />
            <h3 id={`rates-${boxSize.id}-heading`} className="font-semibold">
              {boxSize.name}の送料
            </h3>
            <div className="mt-2 overflow-x-auto">
              <table className="border-collapse text-sm">
                <thead>
                  <tr>
                    <th scope="col" className="border border-gray-300 p-2">
                      発送元＼送り先
                    </th>
                    {table.zones.map((to) => (
                      <th
                        key={to.id}
                        scope="col"
                        className="border border-gray-300 p-2"
                      >
                        {to.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.zones.map((from) => (
                    <tr key={from.id}>
                      <th
                        scope="row"
                        className="border border-gray-300 p-2 text-left"
                      >
                        {from.name}
                      </th>
                      {table.zones.map((to) => {
                        const amount = amountOf.get(
                          `${boxSize.id}:${from.id}:${to.id}`,
                        );
                        return (
                          <td
                            key={to.id}
                            className="border border-gray-300 p-1"
                          >
                            <input
                              name={`rate:${from.id}:${to.id}`}
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]{1,5}"
                              autoComplete="off"
                              aria-label={`${boxSize.name}、${from.name}から${to.name}への送料(円)`}
                              defaultValue={
                                amount === undefined ? "" : String(amount)
                              }
                              className="w-20 rounded border border-gray-400 px-2 py-1 text-right"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button type="submit" className={`mt-3 ${primaryButtonClass}`}>
              {boxSize.name}の送料を保存する
            </button>
          </form>
        ))
      )}
    </section>
  );
}
