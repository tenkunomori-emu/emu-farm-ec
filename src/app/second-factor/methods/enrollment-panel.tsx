"use client";

import Image from "next/image";
import { useActionState } from "react";

import { submitEnrollmentFinish, submitEnrollmentStart } from "./actions";
import {
  type EnrollmentFinishFormState,
  type EnrollmentStartFormState,
  initialEnrollmentFinishFormState,
  initialEnrollmentStartFormState,
} from "./state";

// 最初の手段の登録(SCR-028、FR-247)。認証アプリの入れ方、QR コードの読み方、QR コードを読めないときに
// 手で入れる文字を示す(SCR-004)。QR コードは、「登録を始める」を押したときに作る(AUTH-017)。
// 登録を終えると、手段の一覧(methods-panel.tsx)へ移り、そこで2つ目の手段の登録を勧める(FR-227)。
export function EnrollmentPanel({ linkToken }: { linkToken: string }) {
  const [started, startAction, starting] = useActionState(
    submitEnrollmentStart,
    initialEnrollmentStartFormState,
  );

  if (started.status === "started") {
    return (
      <EnrollmentFinishForm
        linkToken={linkToken}
        factorId={started.factorId}
        qrCode={started.qrCode}
        secret={started.secret}
      />
    );
  }

  const message = startMessage(started);
  return (
    <form action={startAction} className="mt-6 space-y-5">
      <ol className="list-decimal space-y-2 pl-5">
        <li>
          スマートフォンのアプリストアで「認証アプリ」と検索し、無料の認証アプリを入れてください。
        </li>
        <li>
          「登録を始める」を押すと、認証アプリに読み取らせる QR
          コードを示します。
        </li>
      </ol>
      {message && (
        <p
          role="alert"
          className="rounded border border-red-300 bg-red-50 p-3 text-red-800"
        >
          {message}
        </p>
      )}
      <input type="hidden" name="token" value={linkToken} />
      <button
        type="submit"
        disabled={starting}
        className="w-full rounded bg-gray-900 px-4 py-3 font-semibold text-white disabled:opacity-50"
      >
        {starting ? "準備しています" : "登録を始める"}
      </button>
    </form>
  );
}

function EnrollmentFinishForm({
  linkToken,
  factorId,
  qrCode,
  secret,
}: {
  linkToken: string;
  factorId: string;
  qrCode: string;
  secret: string;
}) {
  const [state, formAction, pending] = useActionState(
    submitEnrollmentFinish,
    initialEnrollmentFinishFormState,
  );
  const message = finishMessage(state);

  return (
    <form action={formAction} className="mt-6 space-y-5" noValidate>
      <p>認証アプリで、次の QR コードを読み取ってください。</p>
      <Image
        src={qrCode}
        alt="認証アプリに読み取らせる QR コード"
        width={200}
        height={200}
        unoptimized
        className="mx-auto"
      />
      <div className="space-y-1">
        <p>
          QR
          コードを読み取れないときは、認証アプリで「キーを入力」などを選び、次の文字を入れてください。
        </p>
        <code className="block rounded bg-gray-100 p-3 break-all">
          {secret}
        </code>
      </div>

      {message && (
        <p
          role="alert"
          className="rounded border border-red-300 bg-red-50 p-3 text-red-800"
        >
          {message}
        </p>
      )}

      <input type="hidden" name="token" value={linkToken} />
      <input type="hidden" name="factorId" value={factorId} />

      <div className="space-y-1">
        <label htmlFor="enrollment-code" className="block font-medium">
          認証アプリに表示された6桁のコード
        </label>
        <input
          id="enrollment-code"
          name="code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          className="w-full rounded border border-gray-400 px-3 py-2 tracking-widest"
        />
      </div>

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded bg-gray-900 px-4 py-3 font-semibold text-white disabled:opacity-50"
      >
        {pending ? "確認しています" : "登録する"}
      </button>
    </form>
  );
}

function startMessage(state: EnrollmentStartFormState): string | null {
  switch (state.status) {
    case "idle":
    case "started":
      return null;
    case "locked":
      return "コードの間違いが続いたため、30分止めています。時間をおいてお試しください。";
    case "not_pending":
      return "ログインの期限(1時間)を過ぎました。もう一度ログインしてください。";
    case "link_unusable":
      return "このリンクは使えません。もう一度ログインすると、新しいリンクを送ります。";
    case "rate_limited":
    case "rejected":
      return "送信を受け付けられませんでした。時間をおいて、もう一度お試しください。";
  }
}

function finishMessage(state: EnrollmentFinishFormState): string | null {
  switch (state.status) {
    case "idle":
      return null;
    case "invalid_code":
      return "コードが正しくありません。認証アプリに表示されている、いまのコードを入れてください。";
    case "locked":
      return "コードの間違いが続いたため、30分止めています。時間をおいてお試しください。パスワードを再設定すると、すぐにやり直せます。";
    case "not_pending":
      return "ログインの期限(1時間)を過ぎました。もう一度ログインしてください。";
    case "link_unusable":
      return "このリンクは使えません。もう一度ログインすると、新しいリンクを送ります。";
    case "failed":
      return "ログインを続けられませんでした。もう一度ログインしてください。";
    case "rate_limited":
    case "rejected":
      return "送信を受け付けられませんでした。時間をおいて、もう一度お試しください。";
  }
}
