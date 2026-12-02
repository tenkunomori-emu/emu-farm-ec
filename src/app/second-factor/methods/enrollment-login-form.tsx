"use client";

import { useActionState, useState } from "react";

import { PasswordInput } from "@/components/password-input";

import { submitEnrollmentLogin } from "./actions";
import {
  type EnrollmentLoginFormState,
  initialEnrollmentLoginFormState,
} from "./state";

// リンクを開いた画面で、パスワードを確かめるフォーム(SCR-028、FR-247)。
// この画面でパスワードをまだ確かめていないとき(パスワードを入れた端末と別の端末でリンクを開いたときなど)に示す。
// 入力欄の ID には、フォームごとの接頭辞を付ける(src/app/admin/login/login-form.tsx と同じ理由)。
export function EnrollmentLoginForm({ linkToken }: { linkToken: string }) {
  const [state, formAction, pending] = useActionState(
    submitEnrollmentLogin,
    initialEnrollmentLoginFormState,
  );
  const [email, setEmail] = useState(
    state.status === "idle" ? "" : state.email,
  );
  const message = alertMessage(state);

  return (
    <form action={formAction} className="mt-6 space-y-5" noValidate>
      <p>
        認証アプリを登録する前に、このアカウントのメールアドレスとパスワードを入れてください。
      </p>
      {message && (
        <p
          role="alert"
          className="rounded border border-red-300 bg-red-50 p-3 text-red-800"
        >
          {message}
        </p>
      )}

      <input type="hidden" name="token" value={linkToken} />

      <div className="space-y-1">
        <label htmlFor="enrollment-login-email" className="block font-medium">
          メールアドレス
        </label>
        <input
          id="enrollment-login-email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className="w-full rounded border border-gray-400 px-3 py-2"
        />
      </div>

      <div className="space-y-1">
        <label
          htmlFor="enrollment-login-password"
          className="block font-medium"
        >
          パスワード
        </label>
        <PasswordInput
          id="enrollment-login-password"
          name="password"
          autoComplete="current-password"
          required
          className="w-full rounded border border-gray-400 px-3 py-2"
        />
      </div>

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded bg-gray-900 px-4 py-3 font-semibold text-white disabled:opacity-50"
      >
        {pending ? "送信しています" : "次へ"}
      </button>
    </form>
  );
}

function alertMessage(state: EnrollmentLoginFormState): string | null {
  switch (state.status) {
    case "idle":
      return null;
    case "invalid":
      return "メールアドレスとパスワードを入れてください。";
    case "failed":
      return "メールアドレスかパスワードが正しくありません。";
    case "locked":
      return "パスワードの間違いが続いたため、このメールアドレスでのログインを30分止めています。";
    case "link_unusable":
      return "このリンクは使えません。もう一度ログインすると、新しいリンクを送ります。";
    case "rate_limited":
    case "rejected":
      return "送信を受け付けられませんでした。時間をおいて、もう一度お試しください。";
  }
}
