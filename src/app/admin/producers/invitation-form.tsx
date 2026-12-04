"use client";

import { useActionState } from "react";

import { submitInvitation } from "./actions";
import { initialInvitationFormState } from "./state";

// 生産者の招待のフォーム(SCR-047。FR-001)。誤りを返したときは、入れたメールアドレスを入力欄に戻す。
export function InvitationForm() {
  const [state, formAction, pending] = useActionState(
    submitInvitation,
    initialInvitationFormState,
  );
  const email = state.status === "idle" ? "" : state.email;

  return (
    <form action={formAction} className="mt-4 space-y-4" noValidate>
      <div>
        <label
          htmlFor="producer-invitation-email"
          className="block font-semibold"
        >
          招待するメールアドレス
        </label>
        <input
          // 誤りを返したときに、入れた値で作り直す。
          key={email}
          id="producer-invitation-email"
          name="email"
          type="email"
          autoComplete="off"
          required
          defaultValue={email}
          aria-invalid={state.status === "invalid" || undefined}
          aria-describedby={
            state.status === "idle" ? undefined : "producer-invitation-error"
          }
          className="mt-1 w-full rounded border border-gray-400 px-3 py-2"
        />
        {state.status === "invalid" && (
          <p
            id="producer-invitation-error"
            role="alert"
            className="mt-1 text-red-700"
          >
            メールアドレスの形が正しくありません。
          </p>
        )}
        {state.status === "admin_email" && (
          <p
            id="producer-invitation-error"
            role="alert"
            className="mt-1 text-red-700"
          >
            このメールアドレスは、管理者のアカウントに使われているため、招待を送れません。
          </p>
        )}
        {state.status === "already_producer" && (
          <p
            id="producer-invitation-error"
            role="alert"
            className="mt-1 text-red-700"
          >
            このメールアドレスの会員は、すでに生産者です。
          </p>
        )}
      </div>
      <p className="text-sm text-gray-600">
        まだ受けられていない招待があるメールアドレスに送ると、前のメールのリンクは使えなくなり、新しいリンクのメールが届きます。
      </p>
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded bg-gray-900 px-4 py-3 font-semibold text-white disabled:opacity-50"
      >
        招待を送る
      </button>
    </form>
  );
}
