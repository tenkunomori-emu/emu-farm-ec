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
  YamatoCreditContractInput,
} from "@/modules/producer";

import {
  saveLegalNoticeAction,
  savePageAction,
  saveShippingOriginAction,
  saveYamatoCreditContractAction,
} from "./actions";
import { initialProfileFormState, profileErrorMessage } from "./state";

// 生産者の情報の画面(SCR-039)の4つのフォーム。特定商取引法に基づく表記(FR-012)、生産者のページの情報(FR-014)、
// 発送元の都道府県(FR-028)、ヤマト運輸との掛売り契約の有無(FR-286)を、別々に保存する。
// 入力は、状態(useState)で持つ。誤りを返したときに、入れた値を消さないためである。
// 長さの上限は、サーバーのページから受け取る(モジュールは、サーバーだけが読み込むため)。

export type ProfileFormLimits = {
  sellerNameMaxLength: number;
  representativeNameMaxLength: number;
  addressLineMaxLength: number;
  buildingMaxLength: number;
  displayNameMaxLength: number;
  introductionMaxLength: number;
};

// 誤りを返したが、項目ごとの誤りがないとき(データベースの決まりで断られたとき)の文。
const FORM_ERROR = "保存できませんでした。入力を確かめてください。";

// prefilled は、入力欄の最初の値が、生産者が Stripe に登録した情報から作ったものかである(FR-282)。
// そのときは、まだ保存も公開もしていないことを示す。
export function LegalNoticeForm({
  initial,
  prefilled,
  limits,
}: {
  initial: LegalNoticeInput;
  prefilled: boolean;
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
      {prefilled && (
        <p
          role="note"
          className="rounded border border-gray-300 bg-gray-50 p-3 text-sm"
        >
          Stripe
          の受け取りの登録で入れた情報を、入力欄に入れてあります。まだ保存していません。公開してよい内容かを確かめ、違うところを直してから、保存してください。
        </p>
      )}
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
        id={`${prefix}-postalCode`}
        name="postalCode"
        label="郵便番号"
        hint="7桁の数字。ハイフンは、あってもなくてもかまいません。"
        autoComplete="postal-code"
        inputMode="numeric"
        value={values.postalCode}
        error={errors.postalCode}
        onChange={(value) => update("postalCode", value)}
      />
      <div className="space-y-1">
        <label
          htmlFor={`${prefix}-prefectureCode`}
          className="block font-medium"
        >
          都道府県
        </label>
        <select
          id={`${prefix}-prefectureCode`}
          name="prefectureCode"
          autoComplete="address-level1"
          required
          value={values.prefectureCode}
          onChange={(event) => update("prefectureCode", event.target.value)}
          aria-invalid={errors.prefectureCode !== undefined}
          aria-describedby={
            errors.prefectureCode ? `${prefix}-prefectureCode-error` : undefined
          }
          className="w-full rounded border border-gray-400 px-3 py-2"
        >
          <option value="">選んでください</option>
          {PREFECTURES.map((name, index) => (
            <option key={name} value={String(index + 1)}>
              {name}
            </option>
          ))}
        </select>
        <ErrorText
          id={`${prefix}-prefectureCode-error`}
          error={errors.prefectureCode}
        />
      </div>
      <TextField
        id={`${prefix}-addressLine`}
        name="addressLine"
        label="市区町村と番地"
        hint="番地まで省略せずに入れてください。"
        autoComplete="address-line1"
        maxLength={limits.addressLineMaxLength}
        value={values.addressLine}
        error={errors.addressLine}
        onChange={(value) => update("addressLine", value)}
      />
      <TextField
        id={`${prefix}-building`}
        name="building"
        label="建物名、部屋番号など(なければ空のまま)"
        autoComplete="address-line2"
        maxLength={limits.buildingMaxLength}
        optional
        value={values.building}
        error={errors.building}
        onChange={(value) => update("building", value)}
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

// initial.hasContract は、答えていない生産者では空で、どちらの選択肢も選ばれていない状態で示す。
export function YamatoCreditContractForm({
  initial,
}: {
  initial: YamatoCreditContractInput;
}) {
  const [state, formAction, pending] = useActionState(
    saveYamatoCreditContractAction,
    initialProfileFormState,
  );
  const [value, setValue] = useState(
    state.status === "invalid" ? state.input.hasContract : initial.hasContract,
  );
  const error =
    state.status === "invalid" ? state.errors.hasContract : undefined;
  const prefix = "yamato-credit-contract";

  return (
    <form action={formAction} className="mt-4 space-y-5" noValidate>
      <FormError show={state.status === "invalid" && error === undefined} />
      <fieldset className="space-y-2">
        <legend className="font-medium">
          ヤマト運輸と掛売り契約を結んでいますか
        </legend>
        {(
          [
            ["yes", "結んでいる"],
            ["no", "結んでいない"],
          ] as const
        ).map(([option, label]) => (
          <div key={option} className="flex items-center gap-2">
            <input
              id={`${prefix}-${option}`}
              name="hasContract"
              type="radio"
              value={option}
              checked={value === option}
              onChange={() => setValue(option)}
              aria-describedby={error ? `${prefix}-error` : undefined}
              className="size-4"
            />
            <label htmlFor={`${prefix}-${option}`}>{label}</label>
          </div>
        ))}
        <ErrorText id={`${prefix}-error`} error={error} />
      </fieldset>
      <SubmitButton pending={pending} label="掛売り契約の有無を保存する" />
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
