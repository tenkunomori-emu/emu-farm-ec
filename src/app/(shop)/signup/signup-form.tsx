"use client";

import Link from "next/link";
import { useActionState, useState, useId } from "react";

import { PasswordInput } from "@/components/password-input";
import type { RegistrationApplicationError } from "@/modules/account";

import { submitRegistrationApplication } from "./actions";
import { initialSignupFormState } from "./state";

// 会員の登録の申し込みのフォーム(SCR-022)。
// 受け付けたときは、申し込まれたメールアドレスによらず、同じ表示にする(FR-142)。
// 入力は、状態(useState)で持つ。誤りを返したときに、入れた値を消さないためである
// (React は、フォームの action が終わると、状態で持たない入力を空に戻す)。
// 画面のスクリプトが動く前に送られたときは、ページ全体が作り直される。そのときは、入口が返した値を、
// 最初の値にする(スマートフォンで、読み込みの途中に送られることがあるため)。パスワードは、入れ直してもらう。
export function SignupForm({
  passwordMinLength,
}: {
  passwordMinLength: number;
}) {
  const [state, formAction, pending] = useActionState(
    submitRegistrationApplication,
    initialSignupFormState,
  );
  // 入力欄の ID は、ページごとに重ならないよう、React が作る(Next.js は、前に開いたページを見えない状態で残すことがある)。
  const id = useId();
  const returnedInput =
    state.status === "invalid" || state.status === "rejected"
      ? state.input
      : undefined;
  const [email, setEmail] = useState(returnedInput?.email ?? "");
  const [password, setPassword] = useState("");
  const [agreedToTerms, setAgreedToTerms] = useState(
    returnedInput?.agreedToTerms ?? false,
  );

  if (state.status === "accepted") {
    return (
      <div role="status" className="mt-6 space-y-3">
        <p className="font-semibold">確認のメールを送りました。</p>
        <p>
          メールのリンクを開き、「登録を完了する」を押すと、登録が完了します。リンクの期限は、1時間です。
        </p>
        <p className="text-sm text-gray-600">
          メールが届かないときは、迷惑メールのフォルダを確かめてください。
        </p>
      </div>
    );
  }

  const errors = state.status === "invalid" ? state.errors : [];
  const emailError = errors.includes("email_invalid");
  const passwordErrors = errors.filter(
    (error) => error === "password_too_short" || error === "password_too_long",
  );
  const termsError = errors.includes("terms_not_agreed");

  return (
    <form action={formAction} className="mt-6 space-y-5" noValidate>
      {state.status === "rejected" && (
        <p
          role="alert"
          className="rounded border border-red-300 bg-red-50 p-3 text-red-800"
        >
          送信を受け付けられませんでした。時間をおいて、もう一度お試しください。
        </p>
      )}

      <div className="space-y-1">
        <label htmlFor={`${id}-email`} className="block font-medium">
          メールアドレス
        </label>
        <input
          id={`${id}-email`}
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          aria-invalid={emailError}
          aria-describedby={emailError ? `${id}-email-error` : undefined}
          className="w-full rounded border border-gray-400 px-3 py-2"
        />
        {emailError && (
          <p id={`${id}-email-error`} className="text-sm text-red-700">
            {errorMessage("email_invalid")}
          </p>
        )}
      </div>

      <div className="space-y-1">
        <label htmlFor={`${id}-password`} className="block font-medium">
          パスワード
        </label>
        <PasswordInput
          id={`${id}-password`}
          name="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          aria-invalid={passwordErrors.length > 0}
          aria-describedby={
            passwordErrors.length > 0
              ? `${id}-password-hint ${id}-password-error`
              : `${id}-password-hint`
          }
          className="w-full rounded border border-gray-400 px-3 py-2"
        />
        <p id={`${id}-password-hint`} className="text-sm text-gray-600">
          {passwordMinLength}文字以上にしてください。
        </p>
        {passwordErrors.length > 0 && (
          <p id={`${id}-password-error`} className="text-sm text-red-700">
            {passwordErrors.map((error) => errorMessage(error)).join("")}
          </p>
        )}
      </div>

      <div className="space-y-1">
        <div className="flex items-start gap-2">
          <input
            id={`${id}-agreedToTerms`}
            name="agreedToTerms"
            type="checkbox"
            required
            checked={agreedToTerms}
            onChange={(event) => setAgreedToTerms(event.target.checked)}
            aria-invalid={termsError}
            aria-describedby={termsError ? `${id}-terms-error` : undefined}
            className="mt-1 size-4"
          />
          <label htmlFor={`${id}-agreedToTerms`}>
            <Link
              href="/terms"
              target="_blank"
              className="text-blue-700 underline"
            >
              利用規約
            </Link>
            と
            <Link
              href="/privacy"
              target="_blank"
              className="text-blue-700 underline"
            >
              プライバシーポリシー
            </Link>
            に同意する
          </label>
        </div>
        {termsError && (
          <p id={`${id}-terms-error`} className="text-sm text-red-700">
            {errorMessage("terms_not_agreed")}
          </p>
        )}
      </div>

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded bg-gray-900 px-4 py-3 font-semibold text-white disabled:opacity-50"
      >
        {pending ? "送信しています" : "登録を申し込む"}
      </button>
    </form>
  );
}

function errorMessage(error: RegistrationApplicationError): string {
  switch (error) {
    case "email_invalid":
      return "メールアドレスの形が正しくありません。";
    case "password_too_short":
      return "パスワードが短すぎます。";
    case "password_too_long":
      return "パスワードが長すぎます。短くしてください。";
    case "terms_not_agreed":
      return "利用規約とプライバシーポリシーに同意してください。";
  }
}
