"use client";

import Link from "next/link";
import { useActionState, useState, useId } from "react";

import { submitPasswordResetRequest } from "./actions";
import { initialPasswordResetRequestFormState } from "./state";

// パスワードの再設定の申し込みのフォーム(SCR-026)。loginPath は、戻り先のログインのページである(page.tsx)。
// 受け付けたときは、メールアドレスが登録されているかによらず、同じ表示にする(FR-152)。
// メールアドレスは、状態(useState)で持ち、誤りを返したときに消さない。画面のスクリプトが動く前に送られたときは、
// 入口が返したメールアドレスを、最初の値にする。
export function PasswordResetRequestForm({ loginPath }: { loginPath: string }) {
  const [state, formAction, pending] = useActionState(
    submitPasswordResetRequest,
    initialPasswordResetRequestFormState,
  );
  // 入力欄の ID は、ページごとに重ならないよう、React が作る(Next.js は、前に開いたページを見えない状態で残すことがある)。
  const id = useId();
  const [email, setEmail] = useState(
    state.status === "invalid" || state.status === "rejected"
      ? state.email
      : "",
  );

  if (state.status === "accepted") {
    return (
      <div role="status" className="mt-6 space-y-3">
        <p className="font-semibold">再設定のメールを送りました。</p>
        <p>
          登録されているメールアドレスのときは、再設定のリンクが届きます。リンクを開き、新しいパスワードを決めてください。リンクの期限は、1時間です。
        </p>
        <p className="text-sm text-gray-600">
          メールが届かないときは、迷惑メールのフォルダを確かめてください。
        </p>
        <Link
          href={loginPath}
          className="mt-3 block w-full rounded bg-gray-900 px-4 py-3 text-center font-semibold text-white"
        >
          ログインのページへ
        </Link>
      </div>
    );
  }

  const emailError = state.status === "invalid";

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

      <p>
        登録したメールアドレスを入れてください。パスワードを再設定するリンクを、メールで送ります。
      </p>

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
            メールアドレスの形が正しくありません。
          </p>
        )}
      </div>

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded bg-gray-900 px-4 py-3 font-semibold text-white disabled:opacity-50"
      >
        {pending ? "送信しています" : "再設定のメールを送る"}
      </button>

      <p className="text-center">
        <Link href={loginPath} className="text-blue-700 underline">
          ログインのページへ戻る
        </Link>
      </p>
    </form>
  );
}
