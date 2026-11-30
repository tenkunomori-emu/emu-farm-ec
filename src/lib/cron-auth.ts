import { timingSafeEqual } from "node:crypto";

// 期限で動く処理の入口は、期限で動く処理のきっかけ(Vercel の Cron Jobs)だけが呼べるようにする(基本設計書の SYS-024、OPS-029)。
// Vercel は、呼び出しの Authorization に「Bearer <CRON_SECRET>」を付ける(Vercel の公式ページ「Managing Cron Jobs」)。
// 秘密の値がないときは、どの呼び出しも受け付けない。比べるときは、かかる時間で値を推測されないようにする。
export function isAuthorizedCronRequest(
  authorization: string | null,
  secret: string | undefined,
): boolean {
  if (!secret || !authorization) {
    return false;
  }
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(authorization);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
