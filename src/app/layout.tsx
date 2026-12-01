import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "準備中",
};

// すべてのページに共通のレイアウト。見出しは、画面のまとまりごとのレイアウトに置く。
// 購入者の画面と会員の入口は (shop)/layout.tsx、管理者の画面は見出しを持たない(管理者の画面と購入者の画面は分ける。AUTH-008)。
// パスワードの再設定(SCR-026、SCR-027)は、会員と管理者が使うため、どちらのまとまりにも入れない。
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja" className="h-full antialiased">
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
