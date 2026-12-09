import "server-only";

import { notFound } from "next/navigation";

import {
  getProducerScreenState,
  type ProducerScreenState,
} from "@/modules/producer";

import { requireLoggedInMember } from "./current-member";

// 生産者の画面のページで、ログインしている会員が生産者であることを確かめ、生産者の状態を返す。
// ログインしていない人はログインのページへ、ログインの途中の人は2段階認証の確認へ移す(requireLoggedInMember。AUTH-007、AUTH-013)。
// 生産者の役割がない会員と、役割が外れた生産者には、ページがないことの表示(src/app/not-found.tsx)を示す。
// 役割がない人に、生産者の画面の作りを見せないためである。ページは Suspense の中でこれを呼ぶため、ページの枠を先に返したあとになり、
// HTTP の状態は 404 にならないことがある(画面に示すものは変わる)。
//
// accessToken は、ページが、その人のログインの状態でデータベースを読むために使う(AUTH-040)。
//
// 生産者かどうかは、求めのたびに、データベースの今の役割で決める(AUTH-030)。レイアウトは、同じまとまりのページを移るときに
// 作り直されないため、ここはレイアウトではなく、ページごとに呼ぶ。
export async function requireProducer(currentPath: string): Promise<{
  memberId: string;
  accessToken: string;
  producer: ProducerScreenState;
}> {
  const member = await requireLoggedInMember(currentPath);
  const producer = await getProducerScreenState(member);
  if (!producer) {
    notFound();
  }
  return {
    memberId: member.memberId,
    accessToken: member.accessToken,
    producer,
  };
}
