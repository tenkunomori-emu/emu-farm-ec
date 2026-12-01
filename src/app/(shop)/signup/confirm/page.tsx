import type { Metadata } from "next";
import { Suspense } from "react";

import { ConfirmForm } from "./confirm-form";

export const metadata: Metadata = {
  title: "登録の確認",
};

// 登録の確認(SCR-023)。登録の確認のメールのリンク(/signup/confirm?token=…)から開く。
// 開いただけでは、何も変えない。「登録を完了する」が押されたときにだけ、会員にする(AUTH-017)。
export default function ConfirmPage({
  searchParams,
}: PageProps<"/signup/confirm">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">登録の確認</h1>
      {/* リンクの値は、求めのたびに変わるため、Suspense の中で読む(Next.js の Cache Components) */}
      <Suspense>
        <ConfirmFormWithToken searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function ConfirmFormWithToken({
  searchParams,
}: Pick<PageProps<"/signup/confirm">, "searchParams">) {
  const { token } = await searchParams;
  // 値がないときと、形が違うときは、入口がリンクがないものとして扱う。
  return <ConfirmForm token={typeof token === "string" ? token : ""} />;
}
