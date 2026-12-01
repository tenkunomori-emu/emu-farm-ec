import type { Metadata } from "next";
import { Suspense } from "react";

import { requirePendingSecondFactor } from "@/lib/current-login";

import { SecondFactorCodeForm } from "./code-form";
import { PendingLogoutButton } from "./logout-button";

export const metadata: Metadata = {
  title: "2段階認証の確認",
  robots: { index: false, follow: false },
};

// 2段階認証の確認(SCR-025)。会員と管理者が同じページを使う(議事録_2026_1202)。
// パスワードを確かめたあとの、ログインの途中の人だけが開ける(基本設計書の AUTH-023)。
// 確認済みの手段がある人は、認証アプリのコードを入れる。ない人には、手段を登録するためのリンクを送ったことを示す(FR-248)。
// 戻るページ(会員だけ)は、/second-factor?next=… で受け取る。リンクを記録できなかったときは、?link=failed で受け取る。
export default function SecondFactorPage({
  searchParams,
}: PageProps<"/second-factor">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">2段階認証の確認</h1>
      {/* ログインの状態は、求めのたびに確かめるため、Suspense の中で読む(Next.js の Cache Components) */}
      <Suspense>
        <SecondFactor searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function SecondFactor({
  searchParams,
}: Pick<PageProps<"/second-factor">, "searchParams">) {
  const { next, link } = await searchParams;
  const nextPath = typeof next === "string" ? next : undefined;
  const pending = await requirePendingSecondFactor(nextPath);

  if (pending.needsEnrollment) {
    return (
      <>
        {link === "failed" ? (
          <p
            role="alert"
            className="mt-6 rounded border border-red-300 bg-red-50 p-3 text-red-800"
          >
            認証アプリを登録するためのメールを送れませんでした。ログアウトして、もう一度ログインしてください。
          </p>
        ) : (
          <div className="mt-6 space-y-3">
            <p>
              このアカウントは、ログインに2段階認証が必要です。登録したメールアドレスに、認証アプリを登録するためのリンクを送りました。
            </p>
            <p>
              メールのリンクを開いて、認証アプリを登録してください。リンクの期限は、ログインから1時間です。
            </p>
            <p>
              メールが届かないときや、期限を過ぎたときは、ログアウトして、もう一度ログインしてください。新しいリンクを送ります。
            </p>
          </div>
        )}
        <PendingLogoutButton />
      </>
    );
  }

  return (
    <>
      <p className="mt-6">
        スマートフォンの認証アプリを開き、このサイトのコードを入れてください。
      </p>
      <SecondFactorCodeForm next={nextPath ?? ""} />
      <PendingLogoutButton />
    </>
  );
}
