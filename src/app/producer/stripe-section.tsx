import {
  getStripePublishableKey,
  type ProducerScreen,
  StripeBlockedError,
} from "@/modules/stripe";

import { StripeComponentUnavailable } from "./stripe-component-unavailable";
import { ProducerStripePanel } from "./stripe-panel-loader";

// 生産者の画面のページに、そのページの Stripe の部品を置く(IF-010〜IF-013、IF-020)。
// 公開可能キーは、求めのたびに、鍵の置き間違いを確かめてから渡す(OPS-010)。渡せないときは、部品を読み込まず、
// 部品の場所に、読み込めないことを示す(IF-102)。label は、そのときに示す部品の名前である。
export function ProducerStripeSection({
  screen,
  label,
}: {
  screen: ProducerScreen;
  label: string;
}) {
  let publishableKey: string;
  try {
    publishableKey = getStripePublishableKey();
  } catch (error) {
    if (error instanceof StripeBlockedError) {
      console.error(error.message);
      return <StripeComponentUnavailable label={label} />;
    }
    throw error;
  }
  return (
    <ProducerStripePanel publishableKey={publishableKey} screen={screen} />
  );
}

// Stripe のアカウントがまだない生産者に示す(同意から作り直しまでの間と、作れなかったとき。TRN-034 の下の注記)。
// 部品を使う許可は作れないため、部品は置かない。作り直しは、1時間ごとの処理(OPS-050)が行う。
export function PreparingStripeAccount() {
  return (
    <p className="mt-6">
      売上の受け取りの登録を準備しています。1時間ほどたってから、もう一度開いてください。
    </p>
  );
}
