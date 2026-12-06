"use client";

import dynamic from "next/dynamic";

// Stripe の部品(stripe-panel.tsx)を、ブラウザーでだけ読み込む。部品のライブラリ(Connect.js)は、
// サーバーで画面を作るときには読み込めないためである(@stripe/connect-js の README)。
export const ProducerStripePanel = dynamic(
  () => import("./stripe-panel").then((module) => module.ProducerStripePanel),
  { ssr: false },
);
