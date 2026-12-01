import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Suspense } from "react";

import {
  authUserIdOf,
  checkEnrollmentLink,
  getLoginStatus,
  LOGIN_COOKIE,
} from "@/modules/account";

import { PendingLogoutButton } from "../logout-button";
import { EnrollmentLoginForm } from "./enrollment-login-form";
import { EnrollmentPanel } from "./enrollment-panel";

export const metadata: Metadata = {
  title: "2段階認証の手段",
  robots: { index: false, follow: false },
};

// 2段階認証の手段(SCR-028)。会員と管理者が同じページを使う(議事録_2026_1202)。
// この Issue では、手段を1つも登録していない人の最初の登録(FR-247)を作る。手段を登録するためのリンクのメール(IF-088)の
// /second-factor/methods?token=… から開く。手段の追加と削除(FR-226、FR-244)は、Issue #249 で、この画面に足す。
//
// 登録できるのは、リンクを開いた画面で、パスワードを確かめたログインの途中があるときだけである(FR-247)。
// この画面に、リンクのアカウントのログインの途中がないときは、パスワードを求める。リンクを開いただけでは、何も変えない(AUTH-017)。
export default function SecondFactorMethodsPage({
  searchParams,
}: PageProps<"/second-factor/methods">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">2段階認証の手段</h1>
      {/* リンクとログインの状態は、求めのたびに確かめるため、Suspense の中で読む(Next.js の Cache Components) */}
      <Suspense>
        <Methods searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Methods({
  searchParams,
}: Pick<PageProps<"/second-factor/methods">, "searchParams">) {
  const { token } = await searchParams;
  const linkToken = typeof token === "string" ? token : "";
  const link = await checkEnrollmentLink(linkToken);
  if (link.status !== "usable") {
    // アカウントの種類が分からないため、ログインのページへのリンクは置かない(管理者の入口を示さない。SCR-044)。
    return (
      <p role="alert" className="mt-6">
        このリンクは使えません。リンクの期限(ログインから1時間)を過ぎたか、新しいリンクを送ったか、すでに登録を終えています。
        もう一度ログインすると、新しいリンクを送ります。
      </p>
    );
  }

  // この画面に、リンクのアカウントのログインの途中があるかで、示すものを分ける。
  // 受け付けるかは、登録の操作のたびに、モジュールが確かめる。
  const accessToken = (await cookies()).get(LOGIN_COOKIE.accessToken)?.value;
  const loginStatus = accessToken ? await getLoginStatus(accessToken) : null;
  const pendingHere =
    accessToken !== undefined &&
    loginStatus?.status === "second_factor_required" &&
    authUserIdOf(accessToken) === link.authUserId;

  if (!pendingHere) {
    return <EnrollmentLoginForm linkToken={linkToken} />;
  }
  return (
    <>
      <EnrollmentPanel linkToken={linkToken} />
      <PendingLogoutButton />
    </>
  );
}
