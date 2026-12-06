"use client";

import Link from "next/link";
import { useActionState, useState } from "react";

import { MoveAfterLogin, ScriptedMarker } from "@/components/move-after-login";
import { PasswordInput } from "@/components/password-input";

import { submitAdminLogin } from "./actions";
import { type AdminLoginFormState, initialAdminLoginFormState } from "./state";

// 管理者のログインのフォーム(SCR-044)。作りは、会員のログインのフォーム(src/app/(shop)/login/login-form.tsx)と同じである。
// 会員の登録へのリンクは置かない(管理者は、会員の登録をしない)。
// 入力欄の ID には、フォームごとの接頭辞を付ける。Next.js は、前に開いたページを見えない状態で残すため、
// ページをまたいで ID が重なると、ラベルが見えないページの入力欄を指すためである。
export function AdminLoginForm() {
  const [state, formAction, pending] = useActionState(
    submitAdminLogin,
    initialAdminLoginFormState,
  );
  const [email, setEmail] = useState("email" in state ? state.email : "");
  const message = alertMessage(state);

  if (state.status === "logged_in") {
    return <MoveAfterLogin to={state.to} />;
  }

  return (
    <form action={formAction} className="mt-6 space-y-5" noValidate>
      <ScriptedMarker />
      {message && (
        <p
          role="alert"
          className="rounded border border-red-300 bg-red-50 p-3 text-red-800"
        >
          {message}
        </p>
      )}

      <div className="space-y-1">
        <label htmlFor="admin-login-email" className="block font-medium">
          メールアドレス
        </label>
        <input
          id="admin-login-email"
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
        <label htmlFor="admin-login-password" className="block font-medium">
          パスワード
        </label>
        <PasswordInput
          id="admin-login-password"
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
        {pending ? "送信しています" : "ログインする"}
      </button>

      <p className="text-center">
        <Link
          href="/password-reset?from=admin"
          className="text-blue-700 underline"
        >
          パスワードを忘れたとき
        </Link>
      </p>
    </form>
  );
}

function alertMessage(state: AdminLoginFormState): string | null {
  switch (state.status) {
    case "idle":
    case "logged_in":
      return null;
    case "invalid":
      return "メールアドレスとパスワードを入れてください。";
    case "failed":
      return "メールアドレスかパスワードが正しくありません。";
    case "locked":
      return "パスワードの間違いが続いたため、このメールアドレスでのログインを30分止めています。パスワードを忘れたときは、再設定してください。";
    case "rate_limited":
    case "rejected":
      return "送信を受け付けられませんでした。時間をおいて、もう一度お試しください。";
  }
}
