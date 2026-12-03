"use client";

import Link from "next/link";
import { useActionState, useState } from "react";

import type {
  MemberAddressError,
  MemberAddressField,
  MemberAddressInput,
} from "@/modules/account";

import { saveAddress } from "./actions";
import { ADDRESSES_PATH, initialAddressFormState } from "./state";

// 送り先の住所の保存と更新のフォーム(SCR-030)。
// 入力は、状態(useState)で持つ。誤りを返したときに、入れた値を消さないためである。
// 入力欄の ID には、フォームごとの接頭辞(追加は address-new-、更新は address-<住所の id>-)を付ける。
// Next.js は、前に開いたページを見えない状態で残すため、追加と更新のページで ID が重なると、ラベルが見えないページの
// 入力欄を指すためである。
// 都道府県と長さの上限は、サーバーのページから受け取る(モジュールは、サーバーだけが読み込むため)。
// 「いつもの送り先にする」は、会員が選ぶ。最初の1つを保存するときだけ、はじめからチェックを入れておく(議事録_2026_1203)。
export type AddressFormLimits = {
  prefectures: readonly string[];
  recipientNameMaxLength: number;
  addressLineMaxLength: number;
  buildingMaxLength: number;
};

export function AddressForm({
  addressId,
  initial,
  submitLabel,
  limits,
}: {
  addressId: string | null;
  initial: MemberAddressInput;
  submitLabel: string;
  limits: AddressFormLimits;
}) {
  const [state, formAction, pending] = useActionState(
    saveAddress.bind(null, addressId),
    initialAddressFormState,
  );
  const returned = state.status === "idle" ? undefined : state.input;
  const [values, setValues] = useState<MemberAddressInput>(returned ?? initial);
  const errors = state.status === "invalid" ? state.errors : {};
  const idPrefix = `address-${addressId ?? "new"}`;

  function update<K extends keyof MemberAddressInput>(
    key: K,
    value: MemberAddressInput[K],
  ) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  return (
    <form action={formAction} className="mt-6 space-y-5" noValidate>
      {state.status === "limit_reached" && (
        <p
          role="alert"
          className="rounded border border-red-300 bg-red-50 p-3 text-red-800"
        >
          保存できるのは20件までです。使わない送り先を消してから、保存してください。
        </p>
      )}
      {state.status === "not_found" && (
        <p
          role="alert"
          className="rounded border border-red-300 bg-red-50 p-3 text-red-800"
        >
          この送り先は見つかりません。ほかの画面で消された可能性があります。
        </p>
      )}

      <TextField
        idPrefix={idPrefix}
        field="recipientName"
        label="氏名"
        autoComplete="name"
        maxLength={limits.recipientNameMaxLength}
        values={values}
        errors={errors}
        onChange={update}
      />
      <TextField
        idPrefix={idPrefix}
        field="postalCode"
        label="郵便番号"
        hint="7桁の数字。ハイフンは、あってもなくてもかまいません。"
        autoComplete="postal-code"
        inputMode="numeric"
        values={values}
        errors={errors}
        onChange={update}
      />

      <div className="space-y-1">
        <label
          htmlFor={`${idPrefix}-prefectureCode`}
          className="block font-medium"
        >
          都道府県
        </label>
        <select
          id={`${idPrefix}-prefectureCode`}
          name="prefectureCode"
          autoComplete="address-level1"
          required
          value={values.prefectureCode}
          onChange={(event) => update("prefectureCode", event.target.value)}
          aria-invalid={errors.prefectureCode !== undefined}
          aria-describedby={
            errors.prefectureCode
              ? `${idPrefix}-prefectureCode-error`
              : undefined
          }
          className="w-full rounded border border-gray-400 px-3 py-2"
        >
          <option value="">選んでください</option>
          {limits.prefectures.map((name, index) => (
            <option key={name} value={String(index + 1)}>
              {name}
            </option>
          ))}
        </select>
        {errors.prefectureCode && (
          <p
            id={`${idPrefix}-prefectureCode-error`}
            className="text-sm text-red-700"
          >
            {errorMessage(errors.prefectureCode)}
          </p>
        )}
      </div>

      <TextField
        idPrefix={idPrefix}
        field="addressLine"
        label="市区町村と番地"
        autoComplete="address-line1"
        maxLength={limits.addressLineMaxLength}
        values={values}
        errors={errors}
        onChange={update}
      />
      <TextField
        idPrefix={idPrefix}
        field="building"
        label="建物名、部屋番号など(なければ空のまま)"
        autoComplete="address-line2"
        maxLength={limits.buildingMaxLength}
        optional
        values={values}
        errors={errors}
        onChange={update}
      />
      <TextField
        idPrefix={idPrefix}
        field="phone"
        label="電話番号"
        hint="ハイフンは、あってもなくてもかまいません。"
        autoComplete="tel-national"
        inputMode="tel"
        values={values}
        errors={errors}
        onChange={update}
      />

      <div className="flex items-center gap-2">
        <input
          id={`${idPrefix}-makeDefault`}
          name="makeDefault"
          type="checkbox"
          checked={values.makeDefault}
          onChange={(event) => update("makeDefault", event.target.checked)}
          className="size-4"
        />
        <label htmlFor={`${idPrefix}-makeDefault`}>いつもの送り先にする</label>
      </div>

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded bg-gray-900 px-4 py-3 font-semibold text-white disabled:opacity-50"
      >
        {pending ? "保存しています" : submitLabel}
      </button>
      <p>
        <Link href={ADDRESSES_PATH} className="text-blue-700 underline">
          送り先の一覧に戻る
        </Link>
      </p>
    </form>
  );
}

type TextFieldKey = Exclude<MemberAddressField, "prefectureCode">;

function TextField({
  idPrefix,
  field,
  label,
  hint,
  autoComplete,
  inputMode,
  maxLength,
  optional = false,
  values,
  errors,
  onChange,
}: {
  idPrefix: string;
  field: TextFieldKey;
  label: string;
  hint?: string;
  autoComplete: string;
  inputMode?: "numeric" | "tel";
  maxLength?: number;
  optional?: boolean;
  values: MemberAddressInput;
  errors: Partial<Record<MemberAddressField, MemberAddressError>>;
  onChange: (key: TextFieldKey, value: string) => void;
}) {
  const id = `${idPrefix}-${field}`;
  const error = errors[field];
  const describedBy = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-medium">
        {label}
      </label>
      <input
        id={id}
        name={field}
        type="text"
        autoComplete={autoComplete}
        inputMode={inputMode}
        maxLength={maxLength}
        required={!optional}
        value={values[field]}
        onChange={(event) => onChange(field, event.target.value)}
        aria-invalid={error !== undefined}
        aria-describedby={describedBy || undefined}
        className="w-full rounded border border-gray-400 px-3 py-2"
      />
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-gray-600">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm text-red-700">
          {errorMessage(error)}
        </p>
      )}
    </div>
  );
}

function errorMessage(error: MemberAddressError): string {
  switch (error) {
    case "required":
      return "入力してください。";
    case "too_long":
      return "長すぎます。短くしてください。";
    case "postal_code_invalid":
      return "郵便番号は、7桁の数字で入れてください。";
    case "prefecture_invalid":
      return "都道府県を選んでください。";
    case "phone_invalid":
      return "電話番号は、0で始まる10桁か11桁の数字で入れてください。";
  }
}
