import type { Metadata } from "next";
import { Suspense } from "react";

import { safeNextPath } from "@/modules/account";

import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "ログイン",
};

// ログイン(会員の入口。SCR-024)。どのページからも、見出しの「アカウント」から開ける。
// ログインのあとに戻るページは、/login?next=… で受け取る。このサイトの中のパスだけを受け付ける。
export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">ログイン</h1>
      {/* 戻るページは、求めのたびに変わるため、Suspense の中で読む(Next.js の Cache Components) */}
      <Suspense>
        <LoginFormWithNext searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function LoginFormWithNext({
  searchParams,
}: Pick<PageProps<"/login">, "searchParams">) {
  const { next } = await searchParams;
  return (
    <LoginForm next={safeNextPath(typeof next === "string" ? next : "")} />
  );
}
