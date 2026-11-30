"use client";

import Link from "next/link";
import { useActionState } from "react";

import { completeRegistration } from "./actions";
import { initialConfirmFormState } from "./state";

// 登録の確認のフォーム(SCR-023)。リンクの値を hidden に入れ、「登録を完了する」で入口を呼ぶ(AUTH-017)。
// 結果は、会員にした、すでに会員になっている、期限を過ぎた、リンクがない、の4つである(FR-141、FR-220)。
export function ConfirmForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState(
    completeRegistration,
    initialConfirmFormState,
  );

  switch (state.status) {
    case "confirmed":
      return (
        <Result>
          <p className="font-semibold">登録が完了しました。</p>
          <p>ログインのページから、ログインしてください。</p>
          <LinkButton href="/login">ログインのページへ</LinkButton>
        </Result>
      );
    case "already_confirmed":
      return (
        <Result>
          <p className="font-semibold">この登録は、すでに完了しています。</p>
          <p>ログインのページから、ログインしてください。</p>
          <LinkButton href="/login">ログインのページへ</LinkButton>
        </Result>
      );
    case "expired":
      return (
        <Result>
          <p className="font-semibold">リンクの期限が過ぎています。</p>
          <p>
            リンクの期限は、申し込みから1時間です。もう一度、会員の登録を申し込んでください。
          </p>
          <LinkButton href="/signup">会員の登録へ</LinkButton>
        </Result>
      );
    case "not_found":
      return (
        <Result>
          <p className="font-semibold">このリンクは使えません。</p>
          <p>
            届いたメールのリンクを、もう一度開いてください。それでも使えないときは、もう一度、会員の登録を申し込んでください。
          </p>
          <LinkButton href="/signup">会員の登録へ</LinkButton>
        </Result>
      );
    case "idle":
      return (
        <form action={formAction} className="mt-6 space-y-5">
          <input type="hidden" name="token" value={token} />
          <p>「登録を完了する」を押すと、会員の登録が完了します。</p>
          <button
            type="submit"
            disabled={pending}
            className="w-full rounded bg-gray-900 px-4 py-3 font-semibold text-white disabled:opacity-50"
          >
            {pending ? "送信しています" : "登録を完了する"}
          </button>
        </form>
      );
  }
}

function Result({ children }: { children: React.ReactNode }) {
  return (
    <div role="status" className="mt-6 space-y-3">
      {children}
    </div>
  );
}

function LinkButton({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="mt-3 block w-full rounded bg-gray-900 px-4 py-3 text-center font-semibold text-white"
    >
      {children}
    </Link>
  );
}
