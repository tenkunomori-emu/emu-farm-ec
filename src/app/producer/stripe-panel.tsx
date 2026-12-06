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
import { type ReactNode, useEffect, useState } from "react";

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
// 部品を使う許可を作れないときは、部品が onLoadError を呼ぶ。部品のスクリプト(connect-js.stripe.com)が読み込めないときは、
// 部品は onLoadError を呼ばない(Issue #289)。そのため、スクリプトの読み込みの失敗は、別に受け取り、ページの部品をすべて
// 読み込めないことにする。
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

  const scriptFailed = useScriptLoadFailure(connectInstance);

  return (
    <ConnectComponentsProvider connectInstance={connectInstance}>
      <StripeComponent
        scriptFailed={scriptFailed}
        label="Stripe からのお知らせ"
      >
        {(onLoadError) => (
          <ConnectNotificationBanner onLoadError={onLoadError} />
        )}
      </StripeComponent>
      {screen === "onboarding" && (
        <StripeComponent scriptFailed={scriptFailed} label="受け取りの登録">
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
          <StripeComponent scriptFailed={scriptFailed} label="登録した情報">
            {(onLoadError) => (
              <ConnectAccountManagement onLoadError={onLoadError} />
            )}
          </StripeComponent>
          <StripeComponent
            scriptFailed={scriptFailed}
            label="Stripe からの書類"
          >
            {(onLoadError) => <ConnectDocuments onLoadError={onLoadError} />}
          </StripeComponent>
        </>
      )}
    </ConnectComponentsProvider>
  );
}

// 部品の1つ分の場所。読み込めなかったときは、部品の代わりに、読み込めないことを示す(IF-102)。
function StripeComponent({
  scriptFailed,
  label,
  children,
}: {
  scriptFailed: boolean;
  label: string;
  children: (onLoadError: () => void) => ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  if (failed || scriptFailed) {
    return <StripeComponentUnavailable label={label} />;
  }
  return <div className="mt-6">{children(() => setFailed(true))}</div>;
}

// 部品のスクリプトが読み込めなかったら、true を返す(Issue #289)。
// 部品のライブラリの設定(loadConnectAndInitialize の返す値)の debugInstance() は、スクリプトを読み込んで設定を作り終えると
// 成功し、スクリプトが読み込めないと失敗する。debugInstance() は、公開の型(StripeConnectInstance)にはなく、
// ライブラリの中の型(init.d.ts の StripeConnectInstanceExtended)にある。ライブラリを上げてなくなったときは、
// 確かめずに false のままにする。E2E テスト(tests/e2e/producer-screen.spec.ts)が、そのことを見つける。
function useScriptLoadFailure(connectInstance: StripeConnectInstance): boolean {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const { debugInstance } = connectInstance as StripeConnectInstance & {
      debugInstance?: () => Promise<unknown>;
    };
    if (typeof debugInstance !== "function") {
      return;
    }
    let active = true;
    debugInstance().catch(() => {
      if (active) {
        setFailed(true);
      }
    });
    return () => {
      active = false;
    };
  }, [connectInstance]);
  return failed;
}
