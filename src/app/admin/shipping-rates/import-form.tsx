"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";

import { FileInput } from "@/components/file-input";

import { previewShippingRates, submitShippingRateImport } from "./actions";
import {
  initialShippingRatesPreviewState,
  SHIPPING_RATES_PREVIEW_MESSAGES,
} from "./state";

// 運賃表の取り込みのフォーム(SCR-050。FR-029)。ファイルといつ確かめた運賃かを送ると、取り込む前に中身を示す。
// 管理者が、示した中身をヤマト運輸の運賃一覧表と見比べてから、「取り込む」を押す。
// 地域とサイズの名前は、ページから受け取る(ブラウザで動くこのファイルは、モジュールを読み込まないため)。
// 取り込んだあとは、同じページに戻る。ページは、取り込んだ日時と結果を key にしてこのフォームを作り直し、示した中身を消す。
export function ShippingRatesImportForm({
  regions,
  sizes,
  coolSizes,
  today,
}: {
  regions: readonly string[];
  sizes: readonly number[];
  coolSizes: readonly number[];
  today: string;
}) {
  const [state, formAction, pending] = useActionState(
    previewShippingRates,
    initialShippingRatesPreviewState,
  );
  const checkedOn = state.status === "idle" ? today : state.checkedOn;

  return (
    <>
      <form action={formAction} className="mt-4 space-y-4" noValidate>
        <div>
          <label htmlFor="shipping-rates-file" className="block font-semibold">
            CSV のファイル
          </label>
          <FileInput
            id="shipping-rates-file"
            name="file"
            accept=".csv,text/csv"
            required
            aria-invalid={state.status === "invalid_file" || undefined}
            className="mt-1 block w-full"
          />
        </div>
        <div>
          <label
            htmlFor="shipping-rates-checked-on"
            className="block font-semibold"
          >
            いつ確かめた運賃か
          </label>
          <input
            // 誤りを返したときに、入れた値で作り直す。
            key={checkedOn}
            id="shipping-rates-checked-on"
            name="checkedOn"
            type="date"
            max={today}
            required
            defaultValue={checkedOn}
            aria-invalid={state.status === "invalid_checked_on" || undefined}
            aria-describedby="shipping-rates-checked-on-help"
            className="mt-1 rounded border border-gray-400 px-3 py-2"
          />
          <p
            id="shipping-rates-checked-on-help"
            className="mt-1 text-sm text-gray-600"
          >
            ヤマト運輸の運賃一覧表で、額を確かめた日です。運賃表のページに示します。
          </p>
        </div>
        {(state.status === "invalid_file" ||
          state.status === "invalid_checked_on") && (
          <p role="alert" className="text-red-700">
            {SHIPPING_RATES_PREVIEW_MESSAGES[state.status]}
          </p>
        )}
        {state.status === "invalid_csv" && (
          <div role="alert" className="text-red-700">
            <p>ファイルの中身が、運賃表の形に合いません。</p>
            <ul className="mt-1 list-disc pl-5">
              {state.errors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          </div>
        )}
        <button
          type="submit"
          disabled={pending}
          className="w-full rounded border border-gray-900 px-4 py-3 font-semibold disabled:opacity-50"
        >
          中身を確かめる
        </button>
      </form>

      {state.status === "preview" && (
        <section
          aria-labelledby="shipping-rates-preview-heading"
          className="mt-8"
        >
          <h2
            id="shipping-rates-preview-heading"
            className="text-xl font-semibold"
          >
            取り込む運賃表
          </h2>
          <p className="mt-2">
            いつ確かめた運賃か: {state.checkedOn}
            。額は、税込みの円です。ヤマト運輸の運賃一覧表と見比べてから、取り込んでください。
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="text-right text-sm">
              <caption className="text-left font-semibold">
                宅急便の運賃(発送元の地域とサイズごと)
              </caption>
              <thead>
                <tr>
                  <th scope="col" className="px-2 text-left">
                    発送元
                  </th>
                  <th scope="col" className="px-2">
                    サイズ
                  </th>
                  <th scope="col" className="px-2">
                    同一都道府県内
                  </th>
                  {regions.map((region) => (
                    <th key={region} scope="col" className="px-2">
                      {region}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {regions.flatMap((region, regionIndex) =>
                  sizes.map((size, sizeIndex) => (
                    <tr key={`${region}-${size}`} className="border-t">
                      <th scope="row" className="px-2 text-left">
                        {region}
                      </th>
                      <td className="px-2">{size}</td>
                      <td className="px-2">
                        {state.content.intraPrefectureRates[regionIndex]?.[
                          sizeIndex
                        ]?.toLocaleString("ja-JP") ?? "—"}
                      </td>
                      {state.content.rates[regionIndex][sizeIndex].map(
                        (amount, toIndex) => (
                          <td key={regions[toIndex]} className="px-2">
                            {amount.toLocaleString("ja-JP")}
                          </td>
                        ),
                      )}
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
          <table className="mt-6 text-right text-sm">
            <caption className="text-left font-semibold">
              クール宅急便の料金(宅急便の運賃に足す額)
            </caption>
            <thead>
              <tr>
                <th scope="col" className="px-2">
                  サイズ
                </th>
                <th scope="col" className="px-2">
                  料金
                </th>
              </tr>
            </thead>
            <tbody>
              {coolSizes.map((size, index) => (
                <tr key={size} className="border-t">
                  <td className="px-2">{size}</td>
                  <td className="px-2">
                    {state.content.coolFees[index].toLocaleString("ja-JP")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <form action={submitShippingRateImport} className="mt-6">
            <input type="hidden" name="csv" value={state.csv} />
            <input type="hidden" name="checkedOn" value={state.checkedOn} />
            <ImportButton />
          </form>
        </section>
      )}
    </>
  );
}

// 取り込みのボタン。送っている間は押せなくし、続けて2回取り込まないようにする。
function ImportButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full rounded bg-gray-900 px-4 py-3 font-semibold text-white disabled:opacity-50"
    >
      この運賃表を取り込む
    </button>
  );
}
