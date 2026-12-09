"use client";

import { useActionState, useState } from "react";

import { PREFECTURES } from "@/lib/japanese-address";
import type {
  LegalNoticeField,
  LegalNoticeInput,
  PageField,
  PageInput,
  ProfileInputError,
  ShippingOriginInput,
} from "@/modules/producer";

import {
  saveLegalNoticeAction,
  savePageAction,
  saveShippingOriginAction,
} from "./actions";
import { initialProfileFormState, profileErrorMessage } from "./state";

// 生産者の情報の画面(SCR-039)の3つのフォーム。特定商取引法に基づく表記(FR-012)、生産者のページの情報(FR-014)、
// 発送元の都道府県(FR-028)を、別々に保存する。
// 入力は、状態(useState)で持つ。誤りを返したときに、入れた値を消さないためである。
// 長さの上限は、サーバーのページから受け取る(モジュールは、サーバーだけが読み込むため)。

export type ProfileFormLimits = {
  sellerNameMaxLength: number;
  representativeNameMaxLength: number;
  addressMaxLength: number;
  displayNameMaxLength: number;
  introductionMaxLength: number;
  deliveryDaysMin: number;
  deliveryDaysMax: number;
};

// 誤りを返したが、項目ごとの誤りがないとき(データベースの決まりで断られたとき)の文。
const FORM_ERROR = "保存できませんでした。入力を確かめてください。";

export function LegalNoticeForm({
  initial,
  limits,
}: {
  initial: LegalNoticeInput;
  limits: ProfileFormLimits;
}) {
  const [state, formAction, pending] = useActionState(
    saveLegalNoticeAction,
    initialProfileFormState,
  );
  const [values, setValues] = useState<LegalNoticeInput>(
    state.status === "invalid" ? state.input : initial,
  );
  const errors = state.status === "invalid" ? state.errors : {};
  const update = (key: LegalNoticeField, value: string) =>
    setValues((current) => ({ ...current, [key]: value }));
  const prefix = "legal-notice";

  return (
    <form action={formAction} className="mt-4 space-y-5" noValidate>
      <FormError
        show={state.status === "invalid" && Object.keys(errors).length === 0}
      />
      <fieldset className="space-y-2">
        <legend className="font-medium">個人か法人か</legend>
        {(
          [
            ["individual", "個人"],
            ["corporation", "法人"],
          ] as const
        ).map(([value, label]) => (
          <div key={value} className="flex items-center gap-2">
            <input
              id={`${prefix}-sellerType-${value}`}
              name="sellerType"
              type="radio"
              value={value}
              checked={values.sellerType === value}
              onChange={() => update("sellerType", value)}
              aria-describedby={
                errors.sellerType ? `${prefix}-sellerType-error` : undefined
              }
              className="size-4"
            />
            <label htmlFor={`${prefix}-sellerType-${value}`}>{label}</label>
          </div>
        ))}
        {/* 選ぶ項目のため、空のときも「入力してください」ではなく、選ぶように示す */}
        <ErrorText
          id={`${prefix}-sellerType-error`}
          error={errors.sellerType && "seller_type_invalid"}
        />
      </fieldset>
      <TextField
        id={`${prefix}-sellerName`}
        name="sellerName"
        label="氏名(名称)"
        hint="省略せずに入れてください。屋号やサイトの名前だけでは足りません。"
        autoComplete="organization"
        maxLength={limits.sellerNameMaxLength}
        value={values.sellerName}
        error={errors.sellerName}
        onChange={(value) => update("sellerName", value)}
      />
      {values.sellerType === "corporation" && (
        <TextField
          id={`${prefix}-representativeName`}
          name="representativeName"
          label="代表者または通信販売の業務の責任者の氏名"
          autoComplete="name"
          maxLength={limits.representativeNameMaxLength}
          value={values.representativeName}
          error={errors.representativeName}
          onChange={(value) => update("representativeName", value)}
        />
      )}
      <TextField
        id={`${prefix}-address`}
        name="address"
        label="住所"
        hint="郵便番号から、番地と建物名まで省略せずに入れてください。"
        autoComplete="street-address"
        maxLength={limits.addressMaxLength}
        value={values.address}
        error={errors.address}
        onChange={(value) => update("address", value)}
      />
      <TextField
        id={`${prefix}-phone`}
        name="phone"
        label="電話番号"
        hint="ハイフンは、あってもなくてもかまいません。"
        autoComplete="tel-national"
        inputMode="tel"
        value={values.phone}
        error={errors.phone}
        onChange={(value) => update("phone", value)}
      />
      <TextField
        id={`${prefix}-deliveryDays`}
        name="deliveryDays"
        label="引渡時期(注文から何日以内に発送するか)"
        hint={`${limits.deliveryDaysMin}から${limits.deliveryDaysMax}までの日数を入れてください。注文から30日を超えて発送する商品は売れません。American Express で支払われた注文は、ここに入れた日数にかかわらず、注文から7日以内に発送する必要があります。`}
        autoComplete="off"
        inputMode="numeric"
        value={values.deliveryDays}
        error={errors.deliveryDays}
        onChange={(value) => update("deliveryDays", value)}
      />
      <SubmitButton pending={pending} label="表記を保存する" />
    </form>
  );
}

export function PageForm({
  initial,
  limits,
}: {
  initial: PageInput;
  limits: ProfileFormLimits;
}) {
  const [state, formAction, pending] = useActionState(
    savePageAction,
    initialProfileFormState,
  );
  const [values, setValues] = useState<PageInput>(
    state.status === "invalid" ? state.input : initial,
  );
  const errors: Partial<Record<PageField, ProfileInputError>> =
    state.status === "invalid" ? state.errors : {};
  const prefix = "producer-page";

  return (
    <form action={formAction} className="mt-4 space-y-5" noValidate>
      <FormError
        show={state.status === "invalid" && Object.keys(errors).length === 0}
      />
      <TextField
        id={`${prefix}-displayName`}
        name="displayName"
        label="表示名(なければ空のまま)"
        autoComplete="off"
        maxLength={limits.displayNameMaxLength}
        optional
        value={values.displayName}
        error={errors.displayName}
        onChange={(value) =>
          setValues((current) => ({ ...current, displayName: value }))
        }
      />
      <div className="space-y-1">
        <label htmlFor={`${prefix}-introduction`} className="block font-medium">
          紹介文(なければ空のまま)
        </label>
        <textarea
          id={`${prefix}-introduction`}
          name="introduction"
          rows={6}
          maxLength={limits.introductionMaxLength}
          value={values.introduction}
          onChange={(event) =>
            setValues((current) => ({
              ...current,
              introduction: event.target.value,
            }))
          }
          aria-invalid={errors.introduction !== undefined}
          aria-describedby={
            errors.introduction ? `${prefix}-introduction-error` : undefined
          }
          className="w-full rounded border border-gray-400 px-3 py-2"
        />
        <ErrorText
          id={`${prefix}-introduction-error`}
          error={errors.introduction}
        />
      </div>
      <SubmitButton pending={pending} label="生産者のページの情報を保存する" />
    </form>
  );
}

export function ShippingOriginForm({
  initial,
}: {
  initial: ShippingOriginInput;
}) {
  const [state, formAction, pending] = useActionState(
    saveShippingOriginAction,
    initialProfileFormState,
  );
  const [value, setValue] = useState(
    state.status === "invalid"
      ? state.input.prefectureCode
      : initial.prefectureCode,
  );
  const error =
    state.status === "invalid" ? state.errors.prefectureCode : undefined;
  const id = "shipping-origin-prefectureCode";

  return (
    <form action={formAction} className="mt-4 space-y-5" noValidate>
      <FormError show={state.status === "invalid" && error === undefined} />
      <div className="space-y-1">
        <label htmlFor={id} className="block font-medium">
          発送元の都道府県
        </label>
        <select
          id={id}
          name="prefectureCode"
          required
          value={value}
          onChange={(event) => setValue(event.target.value)}
          aria-invalid={error !== undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="w-full rounded border border-gray-400 px-3 py-2"
        >
          <option value="">選んでください</option>
          {PREFECTURES.map((name, index) => (
            <option key={name} value={String(index + 1)}>
              {name}
            </option>
          ))}
        </select>
        <ErrorText id={`${id}-error`} error={error} />
      </div>
      <SubmitButton pending={pending} label="発送元を保存する" />
    </form>
  );
}

function TextField({
  id,
  name,
  label,
  hint,
  autoComplete,
  inputMode,
  maxLength,
  optional = false,
  value,
  error,
  onChange,
}: {
  id: string;
  name: string;
  label: string;
  hint?: string;
  autoComplete: string;
  inputMode?: "numeric" | "tel";
  maxLength?: number;
  optional?: boolean;
  value: string;
  error: ProfileInputError | undefined;
  onChange: (value: string) => void;
}) {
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
        name={name}
        type="text"
        autoComplete={autoComplete}
        inputMode={inputMode}
        maxLength={maxLength}
        required={!optional}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error !== undefined}
        aria-describedby={describedBy || undefined}
        className="w-full rounded border border-gray-400 px-3 py-2"
      />
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-gray-600">
          {hint}
        </p>
      )}
      <ErrorText id={`${id}-error`} error={error} />
    </div>
  );
}

function ErrorText({
  id,
  error,
}: {
  id: string;
  error: ProfileInputError | undefined;
}) {
  return error ? (
    <p id={id} className="text-sm text-red-700">
      {profileErrorMessage(error)}
    </p>
  ) : null;
}

function FormError({ show }: { show: boolean }) {
  return show ? (
    <p
      role="alert"
      className="rounded border border-red-300 bg-red-50 p-3 text-red-800"
    >
      {FORM_ERROR}
    </p>
  ) : null;
}

function SubmitButton({ pending, label }: { pending: boolean; label: string }) {
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full rounded bg-gray-900 px-4 py-3 font-semibold text-white disabled:opacity-50"
    >
      {pending ? "保存しています" : label}
    </button>
  );
}
