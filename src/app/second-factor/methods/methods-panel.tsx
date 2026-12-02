"use client";

import Image from "next/image";
import Link from "next/link";
import { useActionState } from "react";

import {
  submitAdditionFinish,
  submitAdditionStart,
  submitReauthentication,
  submitRemoval,
} from "./actions";
import {
  type AdditionFinishFormState,
  type AdditionStartFormState,
  initialAdditionFinishFormState,
  initialAdditionStartFormState,
  initialReauthenticationFormState,
  initialRemovalFormState,
  type ReauthenticationFormState,
  type RemovalFormState,
} from "./state";

// ログインを終えた人の、2段階認証の手段の一覧と、追加と削除(SCR-028、SCR-004、FR-226、FR-227、FR-244、FR-251)。
// 追加は、パスワードと今の手段のコードで確かめ直してから、10分の間だけ受け付ける。
// 削除は、パスワードと、残す手段のコードを入れる1回の操作で行い、手段が2つ以上あるときだけ示す。
// 手段が1つだけの人には、2つ目の登録を勧める(FR-227)。

export type MethodView = {
  id: string;
  name: string;
  authenticatorName: string | null;
};

export function MethodsPanel({
  methods,
  additionAllowed,
  continuePath,
}: {
  methods: MethodView[];
  additionAllowed: boolean;
  continuePath: string;
}) {
  const removable = methods.length >= 2;
  return (
    <div className="mt-6 space-y-8">
      {methods.length === 1 && (
        <p className="rounded border border-amber-300 bg-amber-50 p-3 text-amber-900">
          2つ目の手段(別のスマートフォンやタブレットの認証アプリ)の登録をおすすめします。
          手段を1つなくしても、もう1つでログインできます。
        </p>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">登録している手段</h2>
        <ul className="space-y-4">
          {methods.map((method) => (
            <li key={method.id} className="rounded border border-gray-300 p-3">
              <p className="font-medium">{method.name}</p>
              <p className="text-sm text-gray-700">
                {method.authenticatorName
                  ? `認証アプリでの表示: ${method.authenticatorName}`
                  : "この手段は、認証アプリの行に登録の日時が出ません。"}
              </p>
              {removable && <RemovalForm factorId={method.id} />}
            </li>
          ))}
        </ul>
        {!removable && (
          <p className="text-sm text-gray-700">
            手段が1つだけのときは、消せません。消したいときは、先に別の手段を登録してください。
          </p>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">手段を追加する</h2>
        {additionAllowed ? <AdditionPanel /> : <ReauthenticationForm />}
      </section>

      <Link href={continuePath} className="block text-center underline">
        サイトに戻る
      </Link>
    </div>
  );
}

function ReauthenticationForm() {
  const [state, formAction, pending] = useActionState(
    submitReauthentication,
    initialReauthenticationFormState,
  );
  const message = reauthenticationMessage(state);
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <p>
        本人の確認のため、パスワードと、いま登録している認証アプリのコードを入れてください。
        確認から10分の間、手段を追加できます。
      </p>
      {message && <Alert message={message} />}
      <PasswordField id="reauthentication-password" />
      <CodeField
        id="reauthentication-code"
        label="いま登録している認証アプリに表示された6桁のコード"
      />
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded bg-gray-900 px-4 py-3 font-semibold text-white disabled:opacity-50"
      >
        {pending ? "確認しています" : "確認する"}
      </button>
    </form>
  );
}

function AdditionPanel() {
  const [started, startAction, starting] = useActionState(
    submitAdditionStart,
    initialAdditionStartFormState,
  );
  if (started.status === "started") {
    return (
      <AdditionFinishForm
        factorId={started.factorId}
        qrCode={started.qrCode}
        secret={started.secret}
      />
    );
  }
  const message = additionStartMessage(started);
  return (
    <form action={startAction} className="space-y-4">
      <p>
        追加する端末に、無料の認証アプリを入れてから、「追加を始める」を押してください。認証アプリに読み取らせる
        QR コードを示します。
      </p>
      {message && <Alert message={message} />}
      <button
        type="submit"
        disabled={starting}
        className="w-full rounded bg-gray-900 px-4 py-3 font-semibold text-white disabled:opacity-50"
      >
        {starting ? "準備しています" : "追加を始める"}
      </button>
    </form>
  );
}

function AdditionFinishForm({
  factorId,
  qrCode,
  secret,
}: {
  factorId: string;
  qrCode: string;
  secret: string;
}) {
  const [state, formAction, pending] = useActionState(
    submitAdditionFinish,
    initialAdditionFinishFormState,
  );
  const message = additionFinishMessage(state);
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <p>追加する端末の認証アプリで、次の QR コードを読み取ってください。</p>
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
      {message && <Alert message={message} />}
      <input type="hidden" name="factorId" value={factorId} />
      <CodeField
        id="addition-code"
        label="追加する認証アプリに表示された6桁のコード"
      />
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded bg-gray-900 px-4 py-3 font-semibold text-white disabled:opacity-50"
      >
        {pending ? "確認しています" : "追加する"}
      </button>
    </form>
  );
}

function RemovalForm({ factorId }: { factorId: string }) {
  const [state, formAction, pending] = useActionState(
    submitRemoval,
    initialRemovalFormState,
  );
  const message = removalMessage(state);
  return (
    <details className="mt-3">
      <summary className="cursor-pointer underline">この手段を消す</summary>
      <form action={formAction} className="mt-3 space-y-4" noValidate>
        <p>
          本人の確認のため、パスワードと、<strong>残す</strong>
          認証アプリのコードを入れてください。消すと、この画面を除き、ほかの端末のログインは終わります。
        </p>
        {message && <Alert message={message} />}
        <input type="hidden" name="factorId" value={factorId} />
        <PasswordField id={`removal-password-${factorId}`} />
        <CodeField
          id={`removal-code-${factorId}`}
          label="残す認証アプリに表示された6桁のコード"
        />
        <button
          type="submit"
          disabled={pending}
          className="w-full rounded border border-red-700 px-4 py-3 font-semibold text-red-700 disabled:opacity-50"
        >
          {pending ? "確認しています" : "消す"}
        </button>
      </form>
    </details>
  );
}

function PasswordField({ id }: { id: string }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-medium">
        パスワード
      </label>
      <input
        id={id}
        name="password"
        type="password"
        autoComplete="current-password"
        required
        className="w-full rounded border border-gray-400 px-3 py-2"
      />
    </div>
  );
}

function CodeField({ id, label }: { id: string; label: string }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-medium">
        {label}
      </label>
      <input
        id={id}
        name="code"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        required
        className="w-full rounded border border-gray-400 px-3 py-2 tracking-widest"
      />
    </div>
  );
}

function Alert({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="rounded border border-red-300 bg-red-50 p-3 text-red-800"
    >
      {message}
    </p>
  );
}

const LOCKED =
  "パスワードかコードの間違いが続いたため、30分止めています。時間をおいてお試しください。";
const NOT_SIGNED_IN =
  "ログインが終わっています。もう一度ログインしてください。";
const RETRY_LATER =
  "送信を受け付けられませんでした。時間をおいて、もう一度お試しください。";

function reauthenticationMessage(
  state: ReauthenticationFormState,
): string | null {
  switch (state.status) {
    case "idle":
      return null;
    case "failed":
      return "パスワードかコードが正しくありません。";
    case "locked":
      return LOCKED;
    case "not_signed_in":
      return NOT_SIGNED_IN;
    case "rate_limited":
    case "rejected":
      return RETRY_LATER;
  }
}

function additionStartMessage(state: AdditionStartFormState): string | null {
  switch (state.status) {
    case "idle":
    case "started":
      return null;
    case "reauthentication_required":
      return "確認から10分を過ぎました。ページを開き直し、もう一度確認してください。";
    case "too_many":
      return "登録できる手段の数の上限に届いています。使っていない手段を消してから、追加してください。";
    case "not_signed_in":
      return NOT_SIGNED_IN;
    case "rate_limited":
    case "rejected":
      return RETRY_LATER;
  }
}

function additionFinishMessage(state: AdditionFinishFormState): string | null {
  switch (state.status) {
    case "idle":
      return null;
    case "invalid_code":
      return "コードが正しくありません。追加する認証アプリに表示されている、いまのコードを入れてください。";
    case "locked":
      return LOCKED;
    case "reauthentication_required":
      return "確認から10分を過ぎました。ページを開き直し、もう一度確認してください。";
    case "restart":
      return "追加を続けられませんでした。ページを開き直し、最初からやり直してください。";
    case "failed":
    case "not_signed_in":
      return NOT_SIGNED_IN;
    case "rate_limited":
    case "rejected":
      return RETRY_LATER;
  }
}

function removalMessage(state: RemovalFormState): string | null {
  switch (state.status) {
    case "idle":
      return null;
    case "failed":
      return "パスワードかコードが正しくありません。コードは、残す認証アプリのものを入れてください。";
    case "locked":
      return LOCKED;
    case "last_factor":
      return "手段が1つだけのときは、消せません。";
    case "not_found":
      return "この手段は、すでに消されています。ページを開き直してください。";
    case "not_signed_in":
      return NOT_SIGNED_IN;
    case "rate_limited":
    case "rejected":
      return RETRY_LATER;
  }
}
