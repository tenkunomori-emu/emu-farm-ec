"use client";

// 2段階認証の手段(SCR-028)で、送信の結果を受け取れなかったときの表示(Next.js の公式ページ「error.js」)。
// 同じ送り元から送信が続いて、Vercel のファイアウォールが 429 を返したとき(AUTH-043)、通信が切れたとき、
// サーバーの処理が失敗したときに出る。ブラウザからは、どの場合かを見分けられないため、どの場合にも合う文にする。
export default function SecondFactorMethodsError({
  retry,
}: {
  retry: () => void;
}) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">2段階認証の手段</h1>
      <p role="alert" className="mt-6">
        送信できませんでした。時間をおいて、もう一度お試しください。
      </p>
      <button
        type="button"
        onClick={() => retry()}
        className="mt-6 w-full rounded bg-gray-900 px-4 py-3 font-semibold text-white"
      >
        もう一度試す
      </button>
    </main>
  );
}
