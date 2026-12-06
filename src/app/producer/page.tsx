import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { requireProducer } from "@/lib/current-producer";

import { ProducerNav } from "./producer-nav";
import {
  PreparingStripeAccount,
  ProducerStripeSection,
} from "./stripe-section";

export const metadata: Metadata = {
  title: "生産者の画面",
};

const path = "/producer";

const deadlineFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "long",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

// 生産者の画面の入口。生産者の画面の最初の画面(注文の一覧。SCR-033)ができるまでは、ここを最初の画面とする。
// 注文の履歴(FR-148)と、Stripe の求めの知らせのメール(IF-083)のリンクは、ここを開く。
// お知らせのバナー(IF-012)は、登録を終えたあとの求めだけを表示し、登録を終える前は何も表示しない
// (Stripe の公式ページ「Notification banner」)。そのため、Stripe が情報を求めている生産者には、サイトが記録した状態(ENT-005)から、
// 受け取りの登録へ進む案内を示す。登録の部品は、今の求めをいつも集める。
export default function ProducerHomePage() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      {/* ログインの状態と生産者の役割は、求めのたびに確かめるため、Suspense の中で読む(Next.js の Cache Components)。
          見出しも中に置き、生産者でない会員には、生産者の画面の見出しを示さない */}
      <Suspense>
        <ProducerHome />
      </Suspense>
    </main>
  );
}

async function ProducerHome() {
  const { producer } = await requireProducer(path);
  return (
    <>
      <h1 className="text-2xl font-semibold">生産者の画面</h1>
      <ProducerNav current={path} />
      {producer.stripeAccountId === null ? (
        <PreparingStripeAccount />
      ) : (
        <>
          <StripeStatus
            requirementsDue={producer.requirementsDue}
            requirementsDeadline={producer.requirementsDeadline}
            paymentsEnabled={producer.paymentsEnabled}
          />
          <ProducerStripeSection screen="home" label="Stripe からのお知らせ" />
        </>
      )}
    </>
  );
}

// サイトが最後に Stripe から読み直した状態(ENT-005)を示す。
function StripeStatus({
  requirementsDue,
  requirementsDeadline,
  paymentsEnabled,
}: {
  requirementsDue: boolean;
  requirementsDeadline: string | null;
  paymentsEnabled: boolean;
}) {
  if (!requirementsDue && paymentsEnabled) {
    return null;
  }
  return (
    <section className="mt-6 rounded border border-gray-300 p-4">
      {requirementsDue && (
        <>
          <p>
            決済を扱う Stripe
            が、売上の受け取りに必要な情報の提出を求めています。
          </p>
          {requirementsDeadline && (
            <p className="mt-2">
              提出の期限は、
              {deadlineFormat.format(new Date(requirementsDeadline))}
              (日本時間)です。
            </p>
          )}
        </>
      )}
      {!paymentsEnabled && (
        <p className={requirementsDue ? "mt-2" : undefined}>
          Stripe
          が支払いの受け付けを有効にするまで、あなたの商品は注文できません。
        </p>
      )}
      {/* 求めがないのに受け付けが無効なのは、提出した情報を Stripe が確認している間(数十秒から数分)か、
          Stripe が審査で受け付けを止めているときである。どちらかは見分けられないため、確認中とは言い切らない。
          画面は自動では更新しないため、読み込み直すことを案内する。 */}
      {!requirementsDue && !paymentsEnabled && (
        <p className="mt-2">
          情報を提出した直後は、Stripe
          の確認に数分かかることがあります。しばらくしてから、このページを読み込み直してください。
        </p>
      )}
      {requirementsDue && (
        <p className="mt-4">
          <Link
            href="/producer/onboarding"
            className="font-semibold text-blue-700 underline"
          >
            受け取りの登録へ進む
          </Link>
        </p>
      )}
    </section>
  );
}
