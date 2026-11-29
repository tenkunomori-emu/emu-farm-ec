"use client";

// 登録の確認(SCR-023)で、「登録を完了する」の結果を受け取れなかったときの表示(Next.js の公式ページ「error.js」)。
// 通信が切れたときと、サーバーの処理が失敗したときに出る。会員にできたかどうかは、分からない。
// 「もう一度試す」で、「登録を完了する」のボタンに戻る。リンクの値は URL にあるため、押し直せる。
// 押し直したときに、すでに会員になっていれば、その表示になる(FR-141)。
export default function ConfirmError({ retry }: { retry: () => void }) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">登録の確認</h1>
      <p role="alert" className="mt-6">
        登録を完了できたかを確かめられませんでした。時間をおいて、もう一度お試しください。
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
