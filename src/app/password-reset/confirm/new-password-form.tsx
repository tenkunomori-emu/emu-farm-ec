"use client";

import Link from "next/link";
import { useActionState } from "react";

import { PasswordInput } from "@/components/password-input";
import type { PasswordResetLinkStatus } from "@/modules/account";

import { submitNewPassword } from "./actions";
import {
  initialNewPasswordFormState,
  type NewPasswordFormState,
} from "./state";

// 新しいパスワードを決めるフォーム(SCR-027)。リンクの値を hidden に入れ、入口を呼ぶ(AUTH-017)。
// linkStatus は、ページを開いたときのリンクの状態である。使えないリンクでは、フォームを出さない。
// 入力欄の ID には、フォームごとの接頭辞を付ける。Next.js は、前に開いたページを見えない状態で残すため、
// ページをまたいで ID が重なると、ラベルが見えないページの入力欄を指すためである。
export function NewPasswordForm({
  token,
  linkStatus,
  passwordMinLength,
}: {
  token: string;
  linkStatus: PasswordResetLinkStatus;
  passwordMinLength: number;
}) {
  const [state, formAction, pending] = useActionState(
    submitNewPassword,
    initialNewPasswordFormState,
  );

  const status: NewPasswordFormState["status"] =
    state.status === "idle" && linkStatus !== "usable"
      ? linkStatus
      : state.status;

  switch (status) {
    case "reset":
      return (
        <Result>
          <p className="font-semibold">パスワードを再設定しました。</p>
          <p>
            新しいパスワードで、ログインしてください。ほかの端末のログインは、すべて終わらせました。
          </p>
          <LinkButton
            href={state.status === "reset" ? state.loginPath : "/login"}
          >
            ログインのページへ
          </LinkButton>
        </Result>
      );
    case "used":
      return (
        <Result>
          <p className="font-semibold">このリンクは、もう使えません。</p>
          <p>
            リンクは一度だけ使えます。あとから申し込んだときは、新しいメールのリンクだけが使えます。もう一度、再設定を申し込んでください。
          </p>
          <LinkButton href="/password-reset">パスワードの再設定へ</LinkButton>
        </Result>
      );
    case "expired":
      return (
        <Result>
          <p className="font-semibold">リンクの期限が過ぎています。</p>
          <p>
            リンクの期限は、申し込みから1時間です。もう一度、再設定を申し込んでください。
          </p>
          <LinkButton href="/password-reset">パスワードの再設定へ</LinkButton>
        </Result>
      );
    case "not_found":
      return (
        <Result>
          <p className="font-semibold">このリンクは使えません。</p>
          <p>
            届いたメールのリンクを、もう一度開いてください。それでも使えないときは、もう一度、再設定を申し込んでください。
          </p>
          <LinkButton href="/password-reset">パスワードの再設定へ</LinkButton>
        </Result>
      );
    case "idle":
    case "invalid": {
      const error = state.status === "invalid" ? state.error : null;
      return (
        <form action={formAction} className="mt-6 space-y-5" noValidate>
          <input type="hidden" name="token" value={token} />
          <div className="space-y-1">
            <label
              htmlFor="new-password-password"
              className="block font-medium"
            >
              新しいパスワード
            </label>
            <PasswordInput
              id="new-password-password"
              name="password"
              autoComplete="new-password"
              required
              aria-invalid={error !== null}
              aria-describedby={
                error
                  ? "new-password-password-hint new-password-password-error"
                  : "new-password-password-hint"
              }
              className="w-full rounded border border-gray-400 px-3 py-2"
            />
            <p
              id="new-password-password-hint"
              className="text-sm text-gray-600"
            >
              {passwordMinLength}文字以上にしてください。
            </p>
            {error && (
              <p
                id="new-password-password-error"
                className="text-sm text-red-700"
              >
                {error === "password_too_short"
                  ? "パスワードが短すぎます。"
                  : "パスワードが長すぎます。短くしてください。"}
              </p>
            )}
          </div>
          <button
            type="submit"
            disabled={pending}
            className="w-full rounded bg-gray-900 px-4 py-3 font-semibold text-white disabled:opacity-50"
          >
            {pending ? "送信しています" : "パスワードを再設定する"}
          </button>
        </form>
      );
    }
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
