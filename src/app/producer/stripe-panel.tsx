"use client";

import {
  loadConnectAndInitialize,
  type StripeConnectInstance,
} from "@stripe/connect-js";
import {
  ConnectAccountManagement,
  ConnectAccountOnboarding,
  ConnectComponentsProvider,
  ConnectDocuments,
  ConnectNotificationBanner,
} from "@stripe/react-connect-js";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";

import type { ProducerScreen } from "@/modules/stripe";

import { fetchProducerClientSecret } from "./actions";
import { StripeComponentUnavailable } from "./stripe-component-unavailable";

// 生産者の画面に組み込む Stripe の部品(IF-010〜IF-013)。1つのページに1つ置き、そのページの部品を使う許可1つで、
// お知らせのバナー(IF-012)と、そのページの部品を出す(IF-020)。どの部品を出すかは、画面の名前で決まる。
// 許可で入れる部品は、サーバー(「Stripe の窓口」)が同じ画面の名前から決める。
//
// 部品のライブラリは、ブラウザーでだけ読み込む。このファイルは、サーバーで画面を作るときには動かさず、
// stripe-panel-loader.tsx から、ブラウザーでだけ読み込む(Connect.js は、サーバーでは読み込めない)。
// 部品が読み込めないときは、その部品の場所に、読み込めないことを示す。部品を使わない操作は、続けられる(IF-102)。
export function ProducerStripePanel({
  publishableKey,
  screen,
}: {
  publishableKey: string;
  screen: ProducerScreen;
}) {
  const router = useRouter();
  // 部品のライブラリの設定は、ページを開いている間に1回だけ作る。
  const [connectInstance] = useState<StripeConnectInstance>(() =>
    loadConnectAndInitialize({
      publishableKey,
      fetchClientSecret: () => fetchProducerClientSecret(screen),
      locale: "ja-JP",
    }),
  );

  return (
    <ConnectComponentsProvider connectInstance={connectInstance}>
      <StripeComponent label="Stripe からのお知らせ">
        {(onLoadError) => (
          <ConnectNotificationBanner onLoadError={onLoadError} />
        )}
      </StripeComponent>
      {screen === "onboarding" && (
        <StripeComponent label="受け取りの登録">
          {(onLoadError) => (
            <ConnectAccountOnboarding
              // 入力が終わったかは、部品からの合図ではなく、Stripe から読んだアカウントの状態で決める(IF-010)。
              // 部品を閉じたら、生産者の画面の入口に戻り、サイトが記録した状態を示す。
              onExit={() => router.push("/producer")}
              onLoadError={onLoadError}
            />
          )}
        </StripeComponent>
      )}
      {screen === "settings" && (
        <>
          <StripeComponent label="登録した情報">
            {(onLoadError) => (
              <ConnectAccountManagement onLoadError={onLoadError} />
            )}
          </StripeComponent>
          <StripeComponent label="Stripe からの書類">
            {(onLoadError) => <ConnectDocuments onLoadError={onLoadError} />}
          </StripeComponent>
        </>
      )}
    </ConnectComponentsProvider>
  );
}

// 部品の1つ分の場所。読み込めなかったときは、部品の代わりに、読み込めないことを示す(IF-102)。
function StripeComponent({
  label,
  children,
}: {
  label: string;
  children: (onLoadError: () => void) => ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <StripeComponentUnavailable label={label} />;
  }
  return <div className="mt-6">{children(() => setFailed(true))}</div>;
}
