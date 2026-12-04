"use client";

import { useActionState } from "react";

import { PasswordInput } from "@/components/password-input";

import { submitWithdrawal } from "./actions";
import { initialWithdrawalFormState, type WithdrawalFormState } from "./state";

// 退会のフォーム(SCR-031)。退会の前に、パスワードを入れ直してもらう(AUTH-045)。
// 退会できたときは、入口が完了のページへ移す。パスワードは、送るたびに空に戻す。
export function WithdrawForm() {
  const [state, formAction, pending] = useActionState(
    submitWithdrawal,
    initialWithdrawalFormState,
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

      <div className="space-y-1">
        <label htmlFor="withdraw-password" className="block font-medium">
          パスワード
        </label>
        <PasswordInput
          id="withdraw-password"
          name="password"
          autoComplete="current-password"
          required
          className="w-full rounded border border-gray-400 px-3 py-2"
        />
      </div>

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded bg-red-700 px-4 py-3 font-semibold text-white disabled:opacity-50"
      >
        {pending ? "送信しています" : "退会する"}
      </button>
    </form>
  );
}

function alertMessage(state: WithdrawalFormState): string | null {
  switch (state.status) {
    case "idle":
      return null;
    case "invalid":
      return "パスワードを入れてください。";
    case "failed":
      return "パスワードが正しくありません。";
    case "locked":
      return "パスワードの間違いが続いたため、30分止めています。時間をおいて、もう一度お試しください。";
    case "rate_limited":
      return "送信を受け付けられませんでした。時間をおいて、もう一度お試しください。";
    case "not_allowed":
      return "生産者として登録しているアカウントは、今は退会できません。";
  }
}
