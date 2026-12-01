import type { Metadata } from "next";

import { AdminLoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "管理者のログイン",
  // 管理者の入口は、会員が使うページからリンクしない(SCR-044)。検索エンジンにも載せない。
  robots: { index: false, follow: false },
};

// 管理者のログイン(管理者の入口。SCR-044)。管理者の入口の URL から開く。
// パスワードを確かめたら、ログインの途中になり、2段階認証の確認(SCR-025)へ移る(AUTH-008、AUTH-023)。
export default function AdminLoginPage() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">管理者のログイン</h1>
      <AdminLoginForm />
    </main>
  );
}
