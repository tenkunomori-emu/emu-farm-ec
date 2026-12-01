import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "準備中",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja" className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        {/* どのページからも、ログインのページへ行けるようにする(SCR-024)。リンクの先は注文の履歴(SCR-029)で、
            ログインしていない人は、そこからログインのページへ移る。見出しでは、ログインしているかを確かめない。
            確かめると、すべてのページが求めのたびに作り直され、表示が遅くなるためである(NFR-017)。 */}
        <header className="border-b border-gray-200">
          <nav className="mx-auto flex w-full max-w-md justify-end px-4 py-3">
            <Link href="/account/orders" className="text-blue-700 underline">
              アカウント
            </Link>
          </nav>
        </header>
        {children}
      </body>
    </html>
  );
}
