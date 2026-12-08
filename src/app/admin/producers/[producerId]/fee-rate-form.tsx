"use client";

import { useActionState } from "react";

import { FEE_RATE_MESSAGES, initialFeeRateFormState } from "../state";
import { submitFeeRate } from "./actions";

// アプリケーション手数料の率のフォーム(SCR-048。FR-015)。オーナーにだけ示す。
// 誤りを返したときは、入れた率を入力欄に戻す。
export function FeeRateForm({
  producerId,
  currentPercent,
}: {
  producerId: string;
  currentPercent: string;
}) {
  const [state, formAction, pending] = useActionState(
    submitFeeRate,
    initialFeeRateFormState,
  );
  const percent = state.status === "idle" ? currentPercent : state.percent;

  return (
    <form action={formAction} className="mt-4 space-y-4" noValidate>
      <input type="hidden" name="producerId" value={producerId} />
      <div>
        <label htmlFor="producer-fee-percent" className="block font-semibold">
          新しい率(%)
        </label>
        <input
          // 誤りを返したときに、入れた値で作り直す。
          key={percent}
          id="producer-fee-percent"
          name="percent"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          required
          defaultValue={percent}
          aria-invalid={state.status === "invalid_percent" || undefined}
          aria-describedby={
            state.status === "idle"
              ? "producer-fee-percent-help"
              : "producer-fee-percent-help producer-fee-percent-error"
          }
          className="mt-1 w-full rounded border border-gray-400 px-3 py-2"
        />
        <p
          id="producer-fee-percent-help"
          className="mt-1 text-sm text-gray-600"
        >
          0以上100未満の数で、小数2桁まで入れられます。すでにある注文の手数料は、注文の時点の率のまま変わりません。
        </p>
        {state.status !== "idle" && (
          <p
            id="producer-fee-percent-error"
            role="alert"
            className="mt-1 text-red-700"
          >
            {FEE_RATE_MESSAGES[state.status]}
          </p>
        )}
      </div>
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded bg-gray-900 px-4 py-3 font-semibold text-white disabled:opacity-50"
      >
        率を変える
      </button>
    </form>
  );
}
