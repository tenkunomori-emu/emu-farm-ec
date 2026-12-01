"use client";

import Link from "next/link";
import { useActionState, useState, useId } from "react";

import { PasswordInput } from "@/components/password-input";

import { submitLogin } from "./actions";
import { initialLoginFormState, type LoginFormState } from "./state";

// ログインのフォーム(SCR-024)。ログインできたときは、入口が移り先へ移す。
// メールアドレスかパスワードが違うときと、ログインを受け付けないアカウントのときは、同じ表示にする(AUTH-012)。
// メールアドレスは、状態(useState)で持ち、誤りを返したときに消さない。パスワードは、送るたびに空に戻す。
// 画面のスクリプトが動く前に送られたときは、ページ全体が作り直される。そのときは、入口が返したメールアドレスを、
// 最初の値にする(スマートフォンで、読み込みの途中に送られることがあるため)。
export function LoginForm({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState(
    submitLogin,
    initialLoginFormState,
  );
  // 入力欄の ID は、ページごとに重ならないよう、React が作る(Next.js は、前に開いたページを見えない状態で残すことがある)。
  const id = useId();
  const [email, setEmail] = useState(
    state.status === "idle" ? "" : state.email,
  );
  const message = alertMessage(state);

  return (
    <form action={formAction} className="mt-6 space-y-5" noValidate>
      {message && (
        <p
          role="alert"
          className="rounded border border-red-300 bg-red-50 p-3 text-red-800"
        >
          {message}
        </p>
      )}

      <input type="hidden" name="next" value={next} />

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
          className="w-full rounded border border-gray-400 px-3 py-2"
        />
      </div>

      <div className="space-y-1">
        <label htmlFor={`${id}-password`} className="block font-medium">
          パスワード
        </label>
        <PasswordInput
          id={`${id}-password`}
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
        <Link href="/password-reset" className="text-blue-700 underline">
          パスワードを忘れたとき
        </Link>
      </p>

      <p className="text-center">
        <Link href="/signup" className="text-blue-700 underline">
          会員の登録はこちら
        </Link>
      </p>
    </form>
  );
}

function alertMessage(state: LoginFormState): string | null {
  switch (state.status) {
    case "idle":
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
