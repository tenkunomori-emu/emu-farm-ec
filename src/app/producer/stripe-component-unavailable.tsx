// Stripe の部品が読み込めないことを、その部品の場所に示す(IF-102)。部品を使わない操作は、続けられる。
// 公開可能キーを渡せないとき(鍵の置き間違い。OPS-010)には、ページが、部品の代わりに示す。
export function StripeComponentUnavailable({ label }: { label: string }) {
  return (
    <p role="alert" className="mt-6 rounded border border-red-300 p-4">
      「{label}
      」を読み込めませんでした。時間をおいて、ページを開き直してください。
    </p>
  );
}
