import { describe, expect, it, vi } from "vitest";

import {
  createProducerScreenSession,
  getProducerScreenState,
  type ProducerScreenDeps,
} from "./screen";

// 生産者の画面で使う、生産者の状態と、部品を使う許可(IF-020)を、データベースを置き換えて確かめる。
// 生産者の表は、その人のログインの状態で読む(AUTH-040)。ここでは、その人のアクセストークンで読むことと、
// アプリの側でも会員の id と役割が外れていないことで絞ること(AUTH-039)と、読んだ行から返す結果を確かめる。
// データベースの行ごとの決まりが、ログインを終えた、役割が外れていない生産者の、自分の行だけを通すことは、
// pgTAP のテスト(supabase/tests/database/signed_in_reads.test.sql)で確かめている。

const ACCESS_TOKEN = "access-token";
const MEMBER = {
  memberId: "00000000-0000-4000-8000-000000000012",
  accessToken: ACCESS_TOKEN,
};
const STRIPE_ACCOUNT_ID = "acct_1";

type Row = {
  id: string;
  stripe_account_id: string | null;
  stripe_requirements_due: boolean;
  stripe_requirements_deadline: string | null;
  stripe_payments_enabled: boolean;
};

const row: Row = {
  id: "30000000-0000-4000-8000-000000000001",
  stripe_account_id: STRIPE_ACCOUNT_ID,
  stripe_requirements_due: true,
  stripe_requirements_deadline: "2026-12-20T00:00:00+00:00",
  stripe_payments_enabled: false,
};

// その人のログインの状態のクライアントを置き換える。生産者の表を読むと、行ごとの決まりが通した行(result)を返す。
function fakeUserClient(result: { data: Row | null; error: unknown }) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    is: vi.fn(() => query),
    maybeSingle: vi.fn(async () => result),
  };
  const from = vi.fn(() => query);
  return { client: { from }, from, query };
}

function deps(
  result: { data: Row | null; error: unknown },
  clientSecret = "accs_secret_1",
) {
  const user = fakeUserClient(result);
  const createUserClient = vi.fn(() => user.client);
  const gateway = {
    createProducerAccountSession: vi.fn().mockResolvedValue(clientSecret),
  };
  const createStripeGateway = vi.fn(() => gateway);
  const d = {
    createUserClient,
    createStripeGateway,
  } as unknown as ProducerScreenDeps;
  return { deps: d, user, createUserClient, gateway, createStripeGateway };
}

describe("getProducerScreenState", () => {
  it("生産者の表を、その人のアクセストークンで読み、生産者の id と、Stripe のアカウントの ID と、最後に読み直した状態を返す(AUTH-040)", async () => {
    const {
      deps: d,
      user,
      createUserClient,
    } = deps({
      data: row,
      error: null,
    });

    await expect(getProducerScreenState(d, MEMBER)).resolves.toEqual({
      producerId: row.id,
      stripeAccountId: STRIPE_ACCOUNT_ID,
      requirementsDue: true,
      requirementsDeadline: "2026-12-20T00:00:00+00:00",
      paymentsEnabled: false,
    });
    expect(createUserClient).toHaveBeenCalledWith(ACCESS_TOKEN);
    expect(user.from).toHaveBeenCalledWith("producers");
  });

  it("アプリの側でも、確かめた会員の id と、役割が外れていないことで絞る(行ごとの決まりと同じ範囲に限る。AUTH-039)", async () => {
    const { deps: d, user } = deps({ data: row, error: null });

    await getProducerScreenState(d, MEMBER);

    expect(user.query.eq).toHaveBeenCalledWith("member_id", MEMBER.memberId);
    expect(user.query.is).toHaveBeenCalledWith("removed_at", null);
  });

  it("Stripe のアカウントがまだない生産者には、ID を null で返す(TRN-034 の下の注記)", async () => {
    const { deps: d } = deps({
      data: { ...row, stripe_account_id: null },
      error: null,
    });

    const state = await getProducerScreenState(d, MEMBER);

    expect(state?.stripeAccountId).toBeNull();
  });

  it("行ごとの決まりが行を通さない人(生産者の役割がない会員、役割が外れた生産者、ログインを終えていない人)には、null を返す", async () => {
    const { deps: d } = deps({ data: null, error: null });

    await expect(getProducerScreenState(d, MEMBER)).resolves.toBeNull();
  });

  it("データベースの誤りは、そのまま投げる", async () => {
    const error = new Error(
      "JSON object requested, multiple (or no) rows returned",
    );
    const { deps: d } = deps({ data: null, error });

    await expect(getProducerScreenState(d, MEMBER)).rejects.toBe(error);
  });
});

describe("createProducerScreenSession", () => {
  it("生産者の Stripe のアカウントに、指定した画面の許可を作り、client_secret を返す(IF-020)", async () => {
    const {
      deps: d,
      gateway,
      createUserClient,
    } = deps({ data: row, error: null });

    await expect(
      createProducerScreenSession(d, MEMBER, "onboarding"),
    ).resolves.toEqual({ status: "created", clientSecret: "accs_secret_1" });
    expect(createUserClient).toHaveBeenCalledWith(ACCESS_TOKEN);
    expect(gateway.createProducerAccountSession).toHaveBeenCalledWith(
      STRIPE_ACCOUNT_ID,
      "onboarding",
    );
  });

  it("行ごとの決まりが行を通さない人(生産者の役割がない会員、役割が外れた生産者)には、Stripe を呼ばずに not_producer を返す(IF-020)", async () => {
    const { deps: d, createStripeGateway } = deps({ data: null, error: null });

    await expect(
      createProducerScreenSession(d, MEMBER, "settings"),
    ).resolves.toEqual({ status: "not_producer" });
    expect(createStripeGateway).not.toHaveBeenCalled();
  });

  it("Stripe のアカウントがまだない生産者には、Stripe を呼ばずに no_stripe_account を返す", async () => {
    const { deps: d, createStripeGateway } = deps({
      data: { ...row, stripe_account_id: null },
      error: null,
    });

    await expect(
      createProducerScreenSession(d, MEMBER, "onboarding"),
    ).resolves.toEqual({ status: "no_stripe_account" });
    expect(createStripeGateway).not.toHaveBeenCalled();
  });

  it("Stripe の誤りは、そのまま投げる(入口が、部品が読み込めないこととして扱う。IF-102)", async () => {
    const error = new Error("Stripe の誤り");
    const { deps: d, gateway } = deps({ data: row, error: null });
    gateway.createProducerAccountSession.mockRejectedValue(error);

    await expect(createProducerScreenSession(d, MEMBER, "home")).rejects.toBe(
      error,
    );
  });
});
