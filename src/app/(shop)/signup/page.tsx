import type { Metadata } from "next";

import { PASSWORD_MIN_LENGTH } from "@/modules/account";

import { SignupForm } from "./signup-form";

export const metadata: Metadata = {
  title: "会員の登録",
};

// 会員の登録の申し込み(SCR-022)。フォームは、入口(actions.ts)を呼ぶだけにする。
// パスワードの下限は、モジュールの値を渡す。フォームは Client Component で、モジュールを読み込めないためである。
export default function SignupPage() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">会員の登録</h1>
      <SignupForm passwordMinLength={PASSWORD_MIN_LENGTH} />
    </main>
  );
}
