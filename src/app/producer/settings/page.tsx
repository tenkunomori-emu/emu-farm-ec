import type { Metadata } from "next";
import { Suspense } from "react";

import { requireProducer } from "@/lib/current-producer";

import { ProducerNav } from "../producer-nav";
import {
  PreparingStripeAccount,
  ProducerStripeSection,
} from "../stripe-section";

export const metadata: Metadata = {
  title: "受け取りの設定",
};

const path = "/producer/settings";

// 受け取りの設定(SCR-041)。登録した情報を、アカウントの管理の部品(IF-011)で見て直し(FR-010)、
// Stripe が生産者に出す書類を、書類の部品(IF-013)で受け取る。
export default function ProducerSettingsPage() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      {/* ログインの状態と生産者の役割は、求めのたびに確かめるため、Suspense の中で読む(Next.js の Cache Components)。
          見出しも中に置き、生産者でない会員には、生産者の画面の見出しを示さない */}
      <Suspense>
        <ProducerSettings />
      </Suspense>
    </main>
  );
}

async function ProducerSettings() {
  const { producer } = await requireProducer(path);
  return (
    <>
      <h1 className="text-2xl font-semibold">受け取りの設定</h1>
      <ProducerNav current={path} />
      {producer.stripeAccountId === null ? (
        <PreparingStripeAccount />
      ) : (
        <ProducerStripeSection screen="settings" label="受け取りの設定" />
      )}
    </>
  );
}
