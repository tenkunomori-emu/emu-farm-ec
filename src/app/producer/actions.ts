"use server";

import { getLoggedInMember } from "@/lib/current-member";
import { createProducerScreenSession } from "@/modules/producer";
import { isProducerScreen } from "@/modules/stripe";

// 生産者の画面に組み込む Stripe の部品を使う許可(Account Session)の client_secret を返す入口(IF-020)。
// 部品のライブラリ(Connect.js)が、部品を読み込むときと、許可の期限が切れたときに呼ぶ。
//
// ブラウザーから受け取るのは、画面の名前だけである。どの部品を入れるかは、「Stripe の窓口」が画面の名前から決める。
// ログインと生産者の役割は、呼ばれるたびに、データベースで確かめる(AUTH-030)。
// 許可を出せないときは、誤りを投げる。部品のライブラリは、それを部品が読み込めないこととして扱い、
// 画面は、その部品の場所に、読み込めないことを示す(IF-102)。
export async function fetchProducerClientSecret(
  screen: unknown,
): Promise<string> {
  if (!isProducerScreen(screen)) {
    throw new Error("画面の名前が正しくありません");
  }
  const member = await getLoggedInMember();
  if (!member) {
    throw new Error("ログインしていません");
  }
  const result = await createProducerScreenSession(member.accessToken, screen);
  if (result.status !== "created") {
    throw new Error(`部品を使う許可を作れません: ${result.status}`);
  }
  return result.clientSecret;
}
