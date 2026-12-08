import { describe, expect, it } from "vitest";

import {
  calledRpc,
  createFake,
  FAILURE_LIMIT,
  LINK_TOKEN,
  OTHER_AUTH_USER_ID,
  RIGHT_CODE,
  TOKENS,
  WRONG_CODE,
} from "../../../tests/support/fake-second-factor";

import {
  finishEnrollment,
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
