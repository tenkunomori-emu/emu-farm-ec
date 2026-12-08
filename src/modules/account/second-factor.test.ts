import { AuthApiError } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import {
  AUTH_USER_ID,
  calledRpc,
  createFake,
  FAILURE_LIMIT,
  fakeAccessToken,
  LINK_TOKEN,
  MALFORMED_CODE,
  OTHER_AUTH_USER_ID,
  rateLimitedError,
  RIGHT_CODE,
  TOKENS,
  WRONG_CODE,
} from "../../../tests/support/fake-second-factor";

import {
  checkEnrollmentLink,
  finishEnrollment,
  getPendingSecondFactor,
  startEnrollment,
  verifySecondFactor,
} from "./second-factor";

// 2段階目の確認(SCR-025)と、最初の手段の登録(SCR-028)の、断る分岐を確かめる(FR-147、FR-247。基本設計書の AUTH-028、TST-037)。
// Supabase の認証とデータベースは、テストの道具(tests/support/fake-second-factor.ts)で置き換える。
// 通して動くことは、結合テスト(tests/integration/second-factor.test.ts)で確かめている。

const pending = {
  loginStatus: {
    status: "second_factor_required" as const,
    accountKind: "admin" as const,
  },
};

describe("2段階目の確認(verifySecondFactor)の、断る分岐", () => {
  it("形は正しいが違うコードは、間違いを1回数え、invalid_code を返す(AUTH-028)", async () => {
    const { fake, deps } = createFake(pending);

    expect(await verifySecondFactor(deps, TOKENS, WRONG_CODE)).toEqual({
      status: "invalid_code",
    });
    expect(fake.secondFactorFailures).toBe(1);
  });

  it("違うコードで、間違いの数が止める数に届いたときは、locked を返す(AUTH-028)", async () => {
    const { fake, deps } = createFake({
      ...pending,
      secondFactorFailures: FAILURE_LIMIT - 1,
    });

    expect(await verifySecondFactor(deps, TOKENS, WRONG_CODE)).toEqual({
      status: "locked",
    });
    expect(fake.secondFactorFailures).toBe(FAILURE_LIMIT);
  });

  it("ログインを終えた人がコードを送ったときは、not_pending を返し、間違いを数えない", async () => {
    const { fake, deps } = createFake();

    expect(await verifySecondFactor(deps, TOKENS, WRONG_CODE)).toEqual({
      status: "not_pending",
    });
    expect(fake.secondFactorFailures).toBe(0);
  });
});

describe("最初の手段の登録(startEnrollment、finishEnrollment)の、断る分岐", () => {
  it("ほかのアカウントのリンクでは、登録を始めず、link_unusable を返す(FR-247)", async () => {
    const { fake, deps } = createFake({
      ...pending,
      factors: [],
      linkOwner: OTHER_AUTH_USER_ID,
    });

    expect(await startEnrollment(deps, TOKENS, LINK_TOKEN)).toEqual({
      status: "link_unusable",
    });
    expect(fake.factors).toEqual([]);
  });

  it("ほかのアカウントのリンクでは、登録を終えず、link_unusable を返す(FR-247)", async () => {
    const { fake, deps } = createFake({
      ...pending,
      factors: [
        { id: "new-factor", status: "unverified", created_at: "2026-12-08" },
      ],
      linkOwner: OTHER_AUTH_USER_ID,
    });

    expect(
      await finishEnrollment(
        deps,
        TOKENS,
        LINK_TOKEN,
        "new-factor",
        RIGHT_CODE,
      ),
    ).toEqual({ status: "link_unusable" });
    expect(calledRpc(fake, "account_complete_second_factor")).toBe(false);
  });

  it("ログインを終えた人が登録のコードを送ったときは、not_pending を返す", async () => {
    const { fake, deps } = createFake({
      factors: [
        { id: "new-factor", status: "unverified", created_at: "2026-12-08" },
      ],
    });

    expect(
      await finishEnrollment(
        deps,
        TOKENS,
        LINK_TOKEN,
        "new-factor",
        RIGHT_CODE,
      ),
    ).toEqual({ status: "not_pending" });
    expect(calledRpc(fake, "account_complete_second_factor")).toBe(false);
  });

  it("間違いが続いて止まっているときは、正しいコードでも登録を終えず、locked を返す(AUTH-028)", async () => {
    const { fake, deps } = createFake({
      ...pending,
      factors: [
        { id: "new-factor", status: "unverified", created_at: "2026-12-08" },
      ],
      secondFactorFailures: FAILURE_LIMIT,
    });

    expect(
      await finishEnrollment(
        deps,
        TOKENS,
        LINK_TOKEN,
        "new-factor",
        RIGHT_CODE,
      ),
    ).toEqual({ status: "locked" });
    expect(calledRpc(fake, "account_complete_second_factor")).toBe(false);
  });
});

// 手段を始めた(未確認の手段がある)、ログインの途中の画面。
const enrolling = {
  ...pending,
  factors: [
    {
      id: "new-factor",
      status: "unverified" as const,
      created_at: "2026-12-08",
    },
  ],
};

describe("2段階目の確認と、最初の手段の登録の、残りの断る分岐", () => {
  it("2段階目の確認で、確認済みの手段がないときは、no_factor を返し、コードを送らない", async () => {
    const { fake, deps } = createFake({ ...pending, factors: [] });

    expect(await verifySecondFactor(deps, TOKENS, RIGHT_CODE)).toEqual({
      status: "no_factor",
    });
    expect(fake.challengedFactorIds).toEqual([]);
  });

  it("最初の手段の登録で、形の違うコードは、Supabase の認証に送らず、間違いとして数えずに、invalid_code を返す", async () => {
    const { fake, deps } = createFake(enrolling);

    expect(
      await finishEnrollment(
        deps,
        TOKENS,
        LINK_TOKEN,
        "new-factor",
        MALFORMED_CODE,
      ),
    ).toEqual({ status: "invalid_code" });
    expect(fake.challengedFactorIds).toEqual([]);
    expect(fake.secondFactorFailures).toBe(0);
  });

  it("2段階目の確認で、Supabase の認証が回数の制限で断ったときは、rate_limited を返し、間違いとして数えない", async () => {
    const { fake, deps } = createFake({
      ...pending,
      authErrors: { challengeAndVerify: rateLimitedError() },
    });

    expect(await verifySecondFactor(deps, TOKENS, RIGHT_CODE)).toEqual({
      status: "rate_limited",
    });
    expect(fake.secondFactorFailures).toBe(0);
  });

  it("最初の手段の登録を始めるときに、Supabase の認証が回数の制限で断ったときは、rate_limited を返す", async () => {
    const { deps } = createFake({
      ...pending,
      factors: [],
      authErrors: { enroll: rateLimitedError() },
    });

    expect(await startEnrollment(deps, TOKENS, LINK_TOKEN)).toEqual({
      status: "rate_limited",
    });
  });

  it("最初の手段の登録を終えるときに、Supabase の認証が回数の制限で断ったときは、rate_limited を返し、間違いとして数えない", async () => {
    const { fake, deps } = createFake({
      ...enrolling,
      authErrors: { challengeAndVerify: rateLimitedError() },
    });

    expect(
      await finishEnrollment(
        deps,
        TOKENS,
        LINK_TOKEN,
        "new-factor",
        RIGHT_CODE,
      ),
    ).toEqual({ status: "rate_limited" });
    expect(fake.secondFactorFailures).toBe(0);
  });

  it("2段階目の確認で、コードは合ったが、データベースが2段階目を終えなかったときは、rejected を返す", async () => {
    const { deps } = createFake({
      ...pending,
      rpc: {
        account_complete_second_factor: () => ({
          data: { status: "rejected" },
          error: null,
        }),
      },
    });

    expect(await verifySecondFactor(deps, TOKENS, RIGHT_CODE)).toEqual({
      status: "rejected",
    });
  });

  it("最初の手段の登録で、コードは合ったが、データベースが2段階目を終えなかったときは、rejected を返す", async () => {
    const { fake, deps } = createFake({
      ...enrolling,
      rpc: {
        account_complete_second_factor: () => ({
          data: { status: "rejected" },
          error: null,
        }),
      },
    });

    expect(
      await finishEnrollment(
        deps,
        TOKENS,
        LINK_TOKEN,
        "new-factor",
        RIGHT_CODE,
      ),
    ).toEqual({ status: "rejected" });
    expect(calledRpc(fake, "account_complete_second_factor")).toBe(true);
  });

  it("形の違うリンクは、データベースで確かめずに、unusable を返す", async () => {
    const { fake, deps } = createFake();

    expect(await checkEnrollmentLink(deps, "short-token")).toEqual({
      status: "unusable",
    });
    expect(calledRpc(fake, "account_check_second_factor_link")).toBe(false);
  });

  it("退会した会員か外されたスタッフのリンクは、unusable を返す", async () => {
    const { deps } = createFake({ activeAccountKind: null });

    expect(await checkEnrollmentLink(deps, LINK_TOKEN)).toEqual({
      status: "unusable",
    });
  });

  it.each([401, 403])(
    "Supabase の認証がアクセストークンを受け付けない(%s)ときは、ログインの途中でないものとして、not_pending を返す",
    async (status) => {
      const { fake, deps } = createFake({
        ...pending,
        authErrors: {
          getUser: new AuthApiError("Invalid JWT", status, "bad_jwt"),
        },
      });

      expect(await verifySecondFactor(deps, TOKENS, RIGHT_CODE)).toEqual({
        status: "not_pending",
      });
      expect(fake.challengedFactorIds).toEqual([]);
    },
  );

  it("ログインの途中の段階を返す関数は、ログインを終えた人には null を返す", async () => {
    const { deps } = createFake();

    expect(await getPendingSecondFactor(deps, TOKENS.accessToken)).toBeNull();
  });
});

describe("2段階目の確認と、最初の手段の登録の、そのほかの断る分岐", () => {
  it("2段階目の確認で、間違いが続いて止まっているときは、正しいコードでも、コードを送らずに locked を返す(AUTH-028)", async () => {
    const { fake, deps } = createFake({
      ...pending,
      secondFactorFailures: FAILURE_LIMIT,
    });

    expect(await verifySecondFactor(deps, TOKENS, RIGHT_CODE)).toEqual({
      status: "locked",
    });
    expect(fake.challengedFactorIds).toEqual([]);
  });

  it("2段階目の確認で、形の違うコードは、Supabase の認証に送らず、間違いとして数えずに、invalid_code を返す", async () => {
    const { fake, deps } = createFake(pending);

    expect(await verifySecondFactor(deps, TOKENS, MALFORMED_CODE)).toEqual({
      status: "invalid_code",
    });
    expect(fake.challengedFactorIds).toEqual([]);
    expect(fake.secondFactorFailures).toBe(0);
  });

  it("最初の手段の登録を始めるときに、間違いが続いて止まっているときは、手段を作らずに locked を返す(AUTH-028)", async () => {
    const { fake, deps } = createFake({
      ...pending,
      factors: [],
      secondFactorFailures: FAILURE_LIMIT,
    });

    expect(await startEnrollment(deps, TOKENS, LINK_TOKEN)).toEqual({
      status: "locked",
    });
    expect(fake.factors).toEqual([]);
  });

  it("最初の手段の登録を終えるときに、違うコードは、間違いを1回数え、invalid_code を返す(AUTH-028)", async () => {
    const { fake, deps } = createFake(enrolling);

    expect(
      await finishEnrollment(
        deps,
        TOKENS,
        LINK_TOKEN,
        "new-factor",
        WRONG_CODE,
      ),
    ).toEqual({ status: "invalid_code" });
    expect(fake.secondFactorFailures).toBe(1);
  });

  it.each([
    ["期限を過ぎた", "expired"],
    ["使ったか、使えなくした", "used"],
    ["記録にない", "not_found"],
  ] as const)(
    "%sリンクは、unusable を返し、登録を始めない",
    async (_name, linkStatus) => {
      const { fake, deps } = createFake({
        ...pending,
        factors: [],
        linkStatus,
      });

      expect(await checkEnrollmentLink(deps, LINK_TOKEN)).toEqual({
        status: "unusable",
      });
      expect(await startEnrollment(deps, TOKENS, LINK_TOKEN)).toEqual({
        status: "link_unusable",
      });
      expect(fake.factors).toEqual([]);
    },
  );

  it("アクセストークンにログインの状態の ID がないときは、ログインの途中でないものとして、not_pending を返す", async () => {
    const { fake, deps } = createFake(pending);
    const tokens = {
      ...TOKENS,
      accessToken: fakeAccessToken({ sub: AUTH_USER_ID }),
    };

    expect(await verifySecondFactor(deps, tokens, RIGHT_CODE)).toEqual({
      status: "not_pending",
    });
    expect(fake.challengedFactorIds).toEqual([]);
  });

  it("メールアドレスのないアカウントは、ログインの途中でないものとして、not_pending を返す", async () => {
    const { fake, deps } = createFake({ ...pending, email: null });

    expect(await verifySecondFactor(deps, TOKENS, RIGHT_CODE)).toEqual({
      status: "not_pending",
    });
    expect(fake.challengedFactorIds).toEqual([]);
  });

  it("ログインの途中の段階を返す関数は、確認済みの手段がない人には、手段を登録するためのリンクから登録する人と返す(FR-247)", async () => {
    const { fake, deps } = createFake({
      ...pending,
      factors: [
        {
          id: "factor-1",
          status: "unverified",
          created_at: "2026-12-01T00:00:00Z",
        },
      ],
    });

    expect(await getPendingSecondFactor(deps, TOKENS.accessToken)).toEqual({
      accountKind: pending.loginStatus.accountKind,
      needsEnrollment: true,
    });
    expect(calledRpc(fake, "account_verified_factor_count")).toBe(false);
  });

  it("ログインの途中の段階を返す関数は、確認済みの手段がある人には、コードを入れる人と返す(管理用の鍵では読まない。AUTH-040)", async () => {
    const { fake, deps } = createFake(pending);

    expect(await getPendingSecondFactor(deps, TOKENS.accessToken)).toEqual({
      accountKind: pending.loginStatus.accountKind,
      needsEnrollment: false,
    });
    expect(calledRpc(fake, "account_verified_factor_count")).toBe(false);
  });

  it("ログインの途中の段階を返す関数は、手段の数を読む前にログインの状態が終わったときは、null を返す", async () => {
    const { deps } = createFake({
      ...pending,
      rpc: {
        account_current_verified_factor_count: () => ({
          data: null,
          error: null,
        }),
      },
    });

    expect(await getPendingSecondFactor(deps, TOKENS.accessToken)).toBeNull();
  });
});
