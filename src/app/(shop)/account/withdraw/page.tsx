import type { Metadata } from "next";
import { Suspense } from "react";

import { requireLoggedInMember } from "@/lib/current-member";
import { isActiveProducerMember } from "@/modules/producer";

import { AccountNav } from "../account-nav";
import { WITHDRAWAL_PATH } from "./state";
import { WithdrawForm } from "./withdraw-form";

export const metadata: Metadata = {
  title: "退会",
};

// 退会(SCR-031。FR-157、FR-161、NFR-008)。退会で消える情報と、退会したあとのことを示し、パスワードを入れ直して退会する。
// ログインしていない人は、ログインのページへ移る。生産者の役割を持つ会員には、退会できないことを示し、フォームを出さない(TRN-041)。
export default function WithdrawPage() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">退会</h1>
      <AccountNav current={WITHDRAWAL_PATH} />
      {/* ログインの状態は、求めのたびに確かめるため、Suspense の中で読む(Next.js の Cache Components) */}
      <Suspense>
        <Withdraw />
      </Suspense>
    </main>
  );
}

async function Withdraw() {
  const { accessToken } = await requireLoggedInMember(WITHDRAWAL_PATH);
  if (await isActiveProducerMember(accessToken)) {
    return (
      <div role="status" className="mt-6 space-y-3">
        <p className="font-semibold">
          生産者として登録しているアカウントは、今は退会できません。
        </p>
        <p>生産者の退会の手続きは、準備中です。</p>
      </div>
    );
  }
  return (
    <>
      <div className="mt-6 space-y-3">
        <p>
          退会すると、このアカウントではログインできなくなります。退会は取り消せません。
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>保存した送り先の住所と、メールアドレスを消します。</li>
          <li>
            進んでいる注文は、退会したあともそのまま続きます。注文の確認のメールにあるリンクから、注文の画面を開けます。
          </li>
          <li>同じメールアドレスで、もう一度会員に登録できます。</li>
        </ul>
        <p>退会するときは、パスワードを入れてください。</p>
      </div>
      <WithdrawForm />
    </>
  );
}
