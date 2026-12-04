import type { Metadata } from "next";
import Link from "next/link";

import { LOGIN_PATH } from "@/modules/account";

export const metadata: Metadata = {
  title: "生産者として登録しました",
};

// 招待への同意の完了(SCR-032)。同意すると、その会員のログインの状態をすべて終わらせるため(FR-253)、
// ログインが要らないページにし、決まった文だけを示す。
export default function ProducerInvitationDonePage() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">生産者として登録しました</h1>
      <div className="mt-6 space-y-3">
        <p>招待されたメールアドレスと、パスワードで、ログインしてください。</p>
        <p>
          生産者のアカウントは、2段階認証が要ります。ログインのときに、登録したメールアドレスに、2段階認証の設定のためのリンクを送ります。
        </p>
      </div>
      <Link
        href={LOGIN_PATH}
        className="mt-6 block w-full rounded bg-gray-900 px-4 py-3 text-center font-semibold text-white"
      >
        ログインのページへ
      </Link>
    </main>
  );
}
