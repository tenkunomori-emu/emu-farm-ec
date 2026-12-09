// 生産者のページ(SCR-010)と、特定商取引法に基づく表記のページ(SCR-011)の URL。
export function producerPagePath(producerId: string): string {
  return `/producers/${producerId}`;
}

export function legalNoticePath(producerId: string): string {
  return `/producers/${producerId}/legal-notice`;
}
