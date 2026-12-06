import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "ページが見つかりません",
  robots: { index: false, follow: false },
};

// ページがないときと、開く権限のないページ(生産者の役割がない会員が開いた生産者の画面など)で示す。
// 権限がないことと、ページがないことを分けずに示し、権限のない人に、画面の作りを見せない。
export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">ページが見つかりません</h1>
      <p className="mt-6">
        お探しのページは、見つかりませんでした。URL を確かめてください。
      </p>
      <p className="mt-6">
        <Link href="/" className="text-blue-700 underline">
          トップページへ
        </Link>
      </p>
    </main>
  );
}
