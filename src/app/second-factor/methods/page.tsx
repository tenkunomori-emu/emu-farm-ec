import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { clientIpFrom } from "@/lib/client-ip";
import { pathAfterSecondFactor } from "@/lib/login-flow";
import {
  authUserIdOf,
  checkEnrollmentLink,
  getLoginStatus,
  getSecondFactorMethods,
  LOGIN_COOKIE,
  LOGIN_PATH,
  SECOND_FACTOR_PATH,
} from "@/modules/account";

import { PendingLogoutButton } from "../logout-button";
import { EnrollmentLoginForm } from "./enrollment-login-form";
import { EnrollmentPanel } from "./enrollment-panel";
import { MethodsPanel } from "./methods-panel";

export const metadata: Metadata = {
  title: "2段階認証の手段",
  robots: { index: false, follow: false },
};

// 2段階認証の手段(SCR-028)。会員と管理者が同じページを使う(議事録_2026_1202)。
// - /second-factor/methods?token=…: 手段を1つも登録していない人の最初の登録(FR-247)。手段を登録するためのリンクの
//   メール(IF-088)から開く。登録できるのは、リンクを開いた画面で、パスワードを確かめたログインの途中があるときだけである。
//   この画面に、リンクのアカウントのログインの途中がないときは、パスワードを求める。リンクを開いただけでは、何も変えない(AUTH-017)。
// - /second-factor/methods: ログインを終えた人の、手段の一覧と、追加と削除(FR-226、FR-244、FR-251)。
//   最初の登録を終えたあとも、ここへ移り、2つ目の手段の登録を勧める(FR-227)。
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
  if (token === undefined) {
    return <SignedInMethods />;
  }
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

// ログインを終えた人の、手段の一覧と、追加と削除。
// ログインの途中の人は、2段階認証の確認へ移す。ログインしていない人と、1時間を過ぎたログインの途中の人は、
// 会員のログインへ移す。アカウントの種類が分からないため、管理者の入口へは移さない(SCR-044)。
async function SignedInMethods() {
  const accessToken = (await cookies()).get(LOGIN_COOKIE.accessToken)?.value;
  if (!accessToken) {
    redirect(LOGIN_PATH);
  }
  const loginStatus = await getLoginStatus(accessToken);
  if (loginStatus?.status === "second_factor_required") {
    redirect(SECOND_FACTOR_PATH);
  }
  if (loginStatus?.status !== "signed_in") {
    redirect(LOGIN_PATH);
  }
  const continuePath = pathAfterSecondFactor(loginStatus.accountKind);
  const methods = await getSecondFactorMethods(
    accessToken,
    clientIpFrom(await headers()),
  );
  if (!methods) {
    return (
      <p className="mt-6">
        このアカウントでは、2段階認証の手段を使いません。{" "}
        <a href={continuePath} className="underline">
          サイトに戻る
        </a>
      </p>
    );
  }
  return (
    <MethodsPanel
      methods={methods.factors.map((factor) => ({
        id: factor.id,
        name: factor.name,
        registeredAt: formatJst(factor.createdAt),
      }))}
      additionAllowed={methods.additionAllowed}
      continuePath={continuePath}
    />
  );
}

function formatJst(iso: string): string {
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}
