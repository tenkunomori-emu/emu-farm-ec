import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "準備中",
};

// すべてのページに共通のレイアウト。見出しは、画面のまとまりごとのレイアウトに置く。
// 購入者の画面と会員の入口は (shop)/layout.tsx、管理者の画面は見出しを持たない(管理者の画面と購入者の画面は分ける。AUTH-008)。
// パスワードの再設定(SCR-026、SCR-027)は、会員と管理者が使うため、どちらのまとまりにも入れない。
// ページの下の、規約のリンク(SCR-013〜SCR-015)は、どのページからも開けるよう、ここに置く。
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja" className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        {children}
        <footer className="border-t border-gray-200">
          <nav
            aria-label="規約"
            className="mx-auto flex w-full max-w-md flex-wrap justify-center gap-x-4 gap-y-1 px-4 py-4 text-sm"
          >
            <Link href="/terms" className="text-blue-700 underline">
              利用規約(購入者向け)
            </Link>
            <Link href="/producer-terms" className="text-blue-700 underline">
              利用規約(生産者向け)
            </Link>
            <Link href="/privacy" className="text-blue-700 underline">
              プライバシーポリシー
            </Link>
          </nav>
        </footer>
      </body>
    </html>
  );
}
