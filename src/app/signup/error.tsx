"use client";

// 会員の登録の申し込み(SCR-022)で、入口から状態を受け取れなかったときの表示。
// 同じ送り元から送信が続くと、Vercel のファイアウォールが、入口を動かす前に 429 を返す(AUTH-043)。
// そのとき、入口の呼び出しが例外になり、この表示になる(Next.js の公式ページ「error.js」)。
export default function SignupError({ retry }: { retry: () => void }) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">会員の登録</h1>
      <p role="alert" className="mt-6">
        送信が続いたため、しばらく受け付けられません。時間をおいて、もう一度お試しください。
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
