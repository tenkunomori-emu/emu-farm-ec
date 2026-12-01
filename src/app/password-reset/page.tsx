import type { Metadata } from "next";
import { Suspense } from "react";

import { ADMIN_LOGIN_PATH, LOGIN_PATH } from "@/modules/account";

import { PasswordResetRequestForm } from "./request-form";

export const metadata: Metadata = {
  title: "パスワードの再設定",
};

// パスワードの再設定の申し込み(SCR-026)。会員のログインと、管理者のログインの「パスワードを忘れたとき」から開く。
// 管理者のログインからは /password-reset?from=admin で開き、戻り先のリンクを管理者のログインにする。
// 管理者の入口は、会員が使うページからリンクしない(SCR-044)ため、印がないときは、会員のログインを指す。
// 申し込みの処理と表示は、どちらから開いても同じである(FR-152)。
export default function PasswordResetPage({
  searchParams,
}: PageProps<"/password-reset">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">パスワードの再設定</h1>
      {/* 戻り先は、求めのたびに変わるため、Suspense の中で読む(Next.js の Cache Components) */}
      <Suspense>
        <RequestFormWithLoginPath searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function RequestFormWithLoginPath({
  searchParams,
}: Pick<PageProps<"/password-reset">, "searchParams">) {
  const { from } = await searchParams;
  return (
    <PasswordResetRequestForm
      loginPath={from === "admin" ? ADMIN_LOGIN_PATH : LOGIN_PATH}
    />
  );
}
