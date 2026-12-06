import type { Metadata } from "next";
import { Suspense } from "react";

import { requireProducer } from "@/lib/current-producer";

import { ProducerNav } from "../producer-nav";
import {
  PreparingStripeAccount,
  ProducerStripeSection,
} from "../stripe-section";

export const metadata: Metadata = {
  title: "受け取りの登録",
};

const path = "/producer/onboarding";

// 受け取りの登録(SCR-040)。生産者が、売上を受け取るために Stripe に出す情報(本人確認、銀行口座)を、
// 登録の部品(IF-010)で入力する(FR-010)。入力した情報は、部品から Stripe に直接送られ、サイトは受け取らない(SYS-021)。
// 入力が終わったかは、部品からの合図ではなく、Stripe から読んだアカウントの状態で決める(IF-010)。
// 部品の前に、登録の前に用意するものを案内する(ADR-0009 の「影響とリスク」)。
export default function ProducerOnboardingPage() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      {/* ログインの状態と生産者の役割は、求めのたびに確かめるため、Suspense の中で読む(Next.js の Cache Components)。
          見出しも中に置き、生産者でない会員には、生産者の画面の見出しを示さない */}
      <Suspense>
        <ProducerOnboarding />
      </Suspense>
    </main>
  );
}

async function ProducerOnboarding() {
  const { producer } = await requireProducer(path);
  return (
    <>
      <h1 className="text-2xl font-semibold">受け取りの登録</h1>
      <ProducerNav current={path} />
      <section className="mt-6">
        <p>
          売上を受け取るために、決済を扱う Stripe
          に、本人確認の情報と、売上を受け取る銀行口座を登録します。入力した情報は、Stripe
          に直接送られます。
        </p>
        <h2 className="mt-4 font-semibold">登録の前に用意するもの</h2>
        <ul className="mt-2 list-disc pl-6">
          <li>写真付きの身分証明書</li>
          <li>
            スマートフォン(Stripe のログインで、SMS の確認コードを受け取ります)
          </li>
          <li>売上を受け取る銀行口座</li>
        </ul>
      </section>
      {producer.stripeAccountId === null ? (
        <PreparingStripeAccount />
      ) : (
        <ProducerStripeSection screen="onboarding" label="受け取りの登録" />
      )}
    </>
  );
}
