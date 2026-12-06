import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { requireProducer } from "@/lib/current-producer";
import { getStripePublishableKey, StripeBlockedError } from "@/modules/stripe";

import { ProducerNav } from "./producer-nav";
import { StripeComponentUnavailable } from "./stripe-component-unavailable";
import { ProducerStripePanel } from "./stripe-panel-loader";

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
      <h1 className="text-2xl font-semibold">生産者の画面</h1>
      {/* ログインの状態と生産者の役割は、求めのたびに確かめるため、Suspense の中で読む(Next.js の Cache Components) */}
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
      <ProducerNav current={path} />
      {producer.stripeAccountId === null ? (
        <p className="mt-6">
          売上の受け取りの登録を準備しています。1時間ほどたってから、もう一度開いてください。
        </p>
      ) : (
        <>
          <StripeStatus
            requirementsDue={producer.requirementsDue}
            requirementsDeadline={producer.requirementsDeadline}
            paymentsEnabled={producer.paymentsEnabled}
          />
          <StripePanel />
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

// 公開可能キーを渡せないとき(鍵の置き間違い。OPS-010)は、部品を読み込まず、読み込めないことを示す(IF-102)。
function StripePanel() {
  let publishableKey: string;
  try {
    publishableKey = getStripePublishableKey();
  } catch (error) {
    if (error instanceof StripeBlockedError) {
      console.error(error.message);
      return <StripeComponentUnavailable label="Stripe からのお知らせ" />;
    }
    throw error;
  }
  return <ProducerStripePanel publishableKey={publishableKey} screen="home" />;
}
