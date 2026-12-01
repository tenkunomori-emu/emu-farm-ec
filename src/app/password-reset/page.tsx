import type { Metadata } from "next";

import { PasswordResetRequestForm } from "./request-form";

export const metadata: Metadata = {
  title: "パスワードの再設定",
};

// パスワードの再設定の申し込み(SCR-026)。ログインのページの「パスワードを忘れたとき」から開く。
export default function PasswordResetPage() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">パスワードの再設定</h1>
      <PasswordResetRequestForm />
    </main>
  );
}
