import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";
import type { ProducerScreen, StripeGateway } from "@/modules/stripe";

// 生産者の画面(SCR-040、SCR-041 と、生産者の画面の入口)で使う、ログインしている会員の生産者の状態と、
// Stripe の部品を使う許可(IF-020)。
//
// 生産者かどうかは、求めのたびに、データベースの今の役割で決める(AUTH-030)。ページは、表示のたびに getProducerScreenState を呼び、
// 許可の入口は、許可を作るたびに createProducerScreenSession を呼ぶ。生産者の役割が外れた生産者(removed_at がある)は、
// 生産者として扱わず、部品を使う許可も出さない(「生産者のアカウント」の節の、生産者の役割が外れたあとの表)。
//
// 生産者の表は、その人のログインの状態で読む(AUTH-040)。Next.js のアプリは、求めのたびの確かめ(AUTH-030)を通った会員の id と、
// 役割が外れていないことで絞り、データベースの行ごとの決まり(producers_select_own)も、ログインを終えた、役割が外れていない生産者の、
// 自分の行だけを通す。2つの守りで、同じ範囲に限る(AUTH-039、NFR-011)。

type Db = SupabaseClient<Database>;

// 求めのたびの確かめ(AUTH-030)を通った会員の id と、その人のアクセストークン。
export type SignedInMember = { memberId: string; accessToken: string };

export type ProducerScreenDeps = {
  createUserClient: (accessToken: string) => Db;
  createStripeGateway: () => Pick<
    StripeGateway,
    "createProducerAccountSession"
  >;
};

export type ProducerScreenState = {
  producerId: string;
  // Stripe のアカウントがまだないとき(同意から作り直しまでの間と、作れなかったとき。TRN-034 の下の注記)は null。
  stripeAccountId: string | null;
  // 最後に Stripe から読み直した状態(ENT-005)。受け取りの登録への案内を出すかを決める。
  requirementsDue: boolean;
  requirementsDeadline: string | null;
  paymentsEnabled: boolean;
};

export type ProducerScreenSessionResult =
  | { status: "created"; clientSecret: string }
  // 生産者の役割がない、または外れた会員。部品を使う許可を出さない(IF-020)。
  | { status: "not_producer" }
  // Stripe のアカウントがまだない生産者。許可を作れないため、画面は準備中と示す。
  | { status: "no_stripe_account" };

async function readActiveProducer(
  deps: Pick<ProducerScreenDeps, "createUserClient">,
  member: SignedInMember,
) {
  const { data, error } = await deps
    .createUserClient(member.accessToken)
    .from("producers")
    .select(
      "id, stripe_account_id, stripe_requirements_due, stripe_requirements_deadline, stripe_payments_enabled",
    )
    .eq("member_id", member.memberId)
    .is("removed_at", null)
    .maybeSingle();
  if (error) {
    throw error;
  }
  return data;
}

// ログインしている会員の、生産者の状態を返す。生産者の役割がない、または外れた会員と、ログインを終えていない人には null を返す。
export async function getProducerScreenState(
  deps: Pick<ProducerScreenDeps, "createUserClient">,
  member: SignedInMember,
): Promise<ProducerScreenState | null> {
  const producer = await readActiveProducer(deps, member);
  if (!producer) {
    return null;
  }
  return {
    producerId: producer.id,
    stripeAccountId: producer.stripe_account_id,
    requirementsDue: producer.stripe_requirements_due,
    requirementsDeadline: producer.stripe_requirements_deadline,
    paymentsEnabled: producer.stripe_payments_enabled,
  };
}

// ログインしている会員が生産者のときだけ、そのページで使う部品を使う許可を作る(IF-020)。
// 入れる部品は、画面の名前から「Stripe の窓口」が決める。Stripe の誤りと、鍵の置き間違い(StripeBlockedError)は、そのまま投げる。
// 入口は、それを部品が読み込めないこととして扱う(IF-102)。
export async function createProducerScreenSession(
  deps: ProducerScreenDeps,
  member: SignedInMember,
  screen: ProducerScreen,
): Promise<ProducerScreenSessionResult> {
  const producer = await readActiveProducer(deps, member);
  if (!producer) {
    return { status: "not_producer" };
  }
  if (!producer.stripe_account_id) {
    return { status: "no_stripe_account" };
  }
  const clientSecret = await deps
    .createStripeGateway()
    .createProducerAccountSession(producer.stripe_account_id, screen);
  return { status: "created", clientSecret };
}
