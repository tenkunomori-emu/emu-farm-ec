// 求めを送った利用者の IP アドレスを読む。Supabase の認証に渡し、送り元ごとの回数の制限に使う(基本設計書の AUTH-001)。
// Vercel は、x-forwarded-for を、利用者の公開の IP アドレスで書き換え、外から送られた値を通さない
// (Vercel の公式ページ「Request headers」)。複数の値があるときは、最初の値を使う。
// 形の正しさは、渡す側(src/lib/supabase/auth.ts)が確かめる。
export function clientIpFrom(headers: Headers): string | null {
  const forwardedFor = headers.get("x-forwarded-for");
  if (!forwardedFor) {
    return null;
  }
  const first = forwardedFor.split(",", 1)[0].trim();
  return first === "" ? null : first;
}
