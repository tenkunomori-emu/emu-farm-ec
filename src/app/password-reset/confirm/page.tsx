import type { Metadata } from "next";
import { Suspense } from "react";

import { checkPasswordResetLink, PASSWORD_MIN_LENGTH } from "@/modules/account";

import { NewPasswordForm } from "./new-password-form";

export const metadata: Metadata = {
  title: "新しいパスワードを決める",
};

// 新しいパスワードを決める(SCR-027)。パスワードの再設定のメールのリンク(/password-reset/confirm?token=…)から開く。
// 開いたときは、リンクが使えるかを確かめるだけで、何も変えない(AUTH-017)。使えないリンクでは、フォームを出さない。
export default function NewPasswordPage({
  searchParams,
}: PageProps<"/password-reset/confirm">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">新しいパスワードを決める</h1>
      {/* リンクの値は、求めのたびに変わるため、Suspense の中で読む(Next.js の Cache Components) */}
      <Suspense>
        <NewPasswordFormWithToken searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function NewPasswordFormWithToken({
  searchParams,
}: Pick<PageProps<"/password-reset/confirm">, "searchParams">) {
  const { token } = await searchParams;
  const value = typeof token === "string" ? token : "";
  return (
    <NewPasswordForm
      token={value}
      linkStatus={await checkPasswordResetLink(value)}
      passwordMinLength={PASSWORD_MIN_LENGTH}
    />
  );
}
