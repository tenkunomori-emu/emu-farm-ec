import { AuthApiError } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  calledRpc,
  createFake,
  type Fake,
  FAILURE_LIMIT,
  NEW_TOKENS,
  PASSWORD,
  RIGHT_CODE,
  TOKENS,
  WRONG_CODE,
} from "../../../tests/support/fake-second-factor";

import {
  finishAddition,
  getSecondFactorMethods,
  reauthenticateForAddition,
  removeFactor,
  startAddition,
} from "./second-factor-methods";

// 2段階認証の手段の追加と削除(SCR-028)の、断る分岐を確かめる(FR-226、FR-244、FR-251。基本設計書の AUTH-024、AUTH-028、TST-037)。
// Supabase の認証とデータベースは、テストの道具(tests/support/fake-second-factor.ts)で置き換える。
// 通して動くことは、結合テスト(tests/integration/second-factor-methods.test.ts)で確かめている。

const signedOut = { loginStatus: null };

const rateLimited = () =>
  new AuthApiError("Too many requests", 429, "over_request_rate_limit");
const MALFORMED_CODE = "12a456";

// 始めた手段(未確認)がある、確かめ直しから10分の間の画面。
const adding: Partial<Fake> = {
  factors: [
    { id: "factor-1", status: "verified", created_at: "2026-12-01" },
    { id: "new-factor", status: "unverified", created_at: "2026-12-08" },
  ],
};

// 確認済みの手段が2つある画面。factor-2 を消し、factor-1 のコードで確かめる。
const twoFactors: Partial<Fake> = {
  factors: [
    { id: "factor-1", status: "verified", created_at: "2026-12-01" },
    { id: "factor-2", status: "verified", created_at: "2026-12-02" },
  ],
};

afterEach(() => {
  vi.restoreAllMocks();
});

function silenceErrorLog() {
  vi.spyOn(console, "error").mockImplementation(() => {});
}

describe("ログインを終えていない人の操作", () => {
  it("確かめ直しは、not_signed_in を返し、パスワードを確かめない", async () => {
    const { fake, deps } = createFake(signedOut);

    expect(
      await reauthenticateForAddition(deps, TOKENS, PASSWORD, RIGHT_CODE),
    ).toEqual({ status: "not_signed_in" });
    expect(calledRpc(fake, "account_login_allowed")).toBe(false);
  });

  it("追加を始める操作は、not_signed_in を返し、手段を作らない", async () => {
    const { fake, deps } = createFake(signedOut);

    expect(await startAddition(deps, TOKENS)).toEqual({
      status: "not_signed_in",
    });
    expect(fake.factors.map((f) => f.id)).toEqual(["factor-1"]);
  });

  it("追加を終える操作は、not_signed_in を返し、追加を記録しない", async () => {
    const { fake, deps } = createFake({ ...adding, ...signedOut });

    expect(
      await finishAddition(deps, TOKENS, "new-factor", RIGHT_CODE),
    ).toEqual({ status: "not_signed_in" });
    expect(calledRpc(fake, "account_finish_second_factor_addition")).toBe(
      false,
    );
  });

  it("削除は、not_signed_in を返し、手段を消さない", async () => {
    const { fake, deps } = createFake({ ...twoFactors, ...signedOut });

    expect(
      await removeFactor(deps, TOKENS, "factor-2", PASSWORD, RIGHT_CODE),
    ).toEqual({ status: "not_signed_in" });
    expect(calledRpc(fake, "account_remove_second_factor")).toBe(false);
  });
});

describe("確かめ直しから10分を過ぎた画面の追加(AUTH-024、FR-251)", () => {
  it("追加を始める操作は、reauthentication_required を返し、手段を作らない", async () => {
    const { fake, deps } = createFake({ reauthenticationValid: false });

    expect(await startAddition(deps, TOKENS)).toEqual({
      status: "reauthentication_required",
    });
    expect(fake.factors.map((f) => f.id)).toEqual(["factor-1"]);
  });

  it("追加を終える操作は、正しいコードでも reauthentication_required を返し、追加を記録しない", async () => {
    const { fake, deps } = createFake({
      ...adding,
      reauthenticationValid: false,
    });

    expect(
      await finishAddition(deps, TOKENS, "new-factor", RIGHT_CODE),
    ).toEqual({ status: "reauthentication_required" });
    expect(calledRpc(fake, "account_finish_second_factor_addition")).toBe(
      false,
    );
  });
});

describe("追加を終える操作(finishAddition)のコードの間違い(AUTH-028)", () => {
  it("違うコードは、間違いを1回数え、invalid_code を返す", async () => {
    const { fake, deps } = createFake(adding);

    expect(
      await finishAddition(deps, TOKENS, "new-factor", WRONG_CODE),
    ).toEqual({ status: "invalid_code" });
    expect(fake.secondFactorFailures).toBe(1);
  });

  it("違うコードで、間違いの数が止める数に届いたときは、locked を返す", async () => {
    const { fake, deps } = createFake({
      ...adding,
      secondFactorFailures: FAILURE_LIMIT - 1,
    });

    expect(
      await finishAddition(deps, TOKENS, "new-factor", WRONG_CODE),
    ).toEqual({ status: "locked" });
    expect(fake.secondFactorFailures).toBe(FAILURE_LIMIT);
  });

  it("間違いが続いて止まっているときは、正しいコードでも locked を返し、追加を記録しない", async () => {
    const { fake, deps } = createFake({
      ...adding,
      secondFactorFailures: FAILURE_LIMIT,
    });

    expect(
      await finishAddition(deps, TOKENS, "new-factor", RIGHT_CODE),
    ).toEqual({ status: "locked" });
    expect(calledRpc(fake, "account_finish_second_factor_addition")).toBe(
      false,
    );
  });
});

describe("追加と削除の前の確かめ直しで、間違いが続いたとき(AUTH-026、AUTH-028、FR-251)", () => {
  it.each([
    ["コードの間違いで止まっている", { secondFactorFailures: FAILURE_LIMIT }],
    ["パスワードの間違いで止まっている", { passwordFailures: FAILURE_LIMIT }],
  ])(
    "%sときは、追加の確かめ直しは、正しいパスワードとコードでも locked を返す",
    async (_name, state) => {
      const { fake, deps } = createFake(state);

      expect(
        await reauthenticateForAddition(deps, TOKENS, PASSWORD, RIGHT_CODE),
      ).toEqual({ status: "locked" });
      expect(calledRpc(fake, "account_record_reauthentication")).toBe(false);
    },
  );

  it("コードの間違いで止まっているときは、削除は、正しいパスワードとコードでも locked を返し、手段を消さない", async () => {
    const { fake, deps } = createFake({
      ...twoFactors,
      secondFactorFailures: FAILURE_LIMIT,
    });

    expect(
      await removeFactor(deps, TOKENS, "factor-2", PASSWORD, RIGHT_CODE),
    ).toEqual({ status: "locked" });
    expect(calledRpc(fake, "account_remove_second_factor")).toBe(false);
  });

  it("追加の確かめ直しで、違うコードにより止める数に届いたときは、locked を返す", async () => {
    const { fake, deps } = createFake({
      secondFactorFailures: FAILURE_LIMIT - 1,
    });

    expect(
      await reauthenticateForAddition(deps, TOKENS, PASSWORD, WRONG_CODE),
    ).toEqual({ status: "locked" });
    expect(fake.secondFactorFailures).toBe(FAILURE_LIMIT);
  });

  it("削除の確かめ直しで、違うコードにより止める数に届いたときは、locked を返し、手段を消さない", async () => {
    const { fake, deps } = createFake({
      ...twoFactors,
      secondFactorFailures: FAILURE_LIMIT - 1,
    });

    expect(
      await removeFactor(deps, TOKENS, "factor-2", PASSWORD, WRONG_CODE),
    ).toEqual({ status: "locked" });
    expect(fake.secondFactorFailures).toBe(FAILURE_LIMIT);
    expect(calledRpc(fake, "account_remove_second_factor")).toBe(false);
  });
});

// コードが合ったあと、同じ時にログインの状態が終わったなどで、データベースが書き込みを断ったとき。
// コードが合うと前のリフレッシュトークンは使えなくなるため、新しいトークンを返す(議事録_2026_1202)。
describe("コードが合ったあとに、データベースが断ったとき", () => {
  it.each([
    ["記録しなかった", { data: false, error: null }],
    ["エラーを返した", { data: null, error: { message: "断った" } }],
  ])(
    "確かめ直しを%sときは、not_signed_in と新しいトークンを返す",
    async (_name, result) => {
      silenceErrorLog();
      const { deps } = createFake({
        rpc: { account_record_reauthentication: () => result },
      });

      expect(
        await reauthenticateForAddition(deps, TOKENS, PASSWORD, RIGHT_CODE),
      ).toEqual({ status: "not_signed_in", tokens: NEW_TOKENS });
    },
  );

  it.each([
    ["終えなかった", { data: { status: "rejected" }, error: null }],
    ["エラーを返した", { data: null, error: { message: "断った" } }],
  ])(
    "追加の記録を%sときは、rejected と新しいトークンを返す",
    async (_name, result) => {
      silenceErrorLog();
      const { deps } = createFake({
        ...adding,
        rpc: { account_finish_second_factor_addition: () => result },
      });

      expect(
        await finishAddition(deps, TOKENS, "new-factor", RIGHT_CODE),
      ).toEqual({
        status: "rejected",
        tokens: NEW_TOKENS,
        notificationIds: [],
      });
    },
  );

  it.each([
    ["消さなかった", { data: { status: "rejected" }, error: null }],
    ["エラーを返した", { data: null, error: { message: "断った" } }],
  ])(
    "削除で、手段を%sときは、rejected と新しいトークンを返す",
    async (_name, result) => {
      silenceErrorLog();
      const { deps } = createFake({
        ...twoFactors,
        rpc: { account_remove_second_factor: () => result },
      });

      expect(
        await removeFactor(deps, TOKENS, "factor-2", PASSWORD, RIGHT_CODE),
      ).toEqual({ status: "rejected", tokens: NEW_TOKENS });
    },
  );
});

describe("手段の画面の表示(getSecondFactorMethods)", () => {
  it.each([
    ["ログインを終えていない人", signedOut],
    ["確認済みの手段がない人", { factors: [] }],
  ])("%sには、null を返す", async (_name, state) => {
    const { deps } = createFake(state);

    expect(await getSecondFactorMethods(deps, TOKENS.accessToken)).toBeNull();
  });
});

describe("追加の、残りの断る分岐", () => {
  it.each([
    ["回数の制限で断った", rateLimited(), "rate_limited"],
    [
      "手段の数の上限で断った",
      new AuthApiError(
        "Maximum number of verified factors reached",
        422,
        "too_many_enrolled_mfa_factors",
      ),
      "too_many",
    ],
  ])(
    "追加を始めるときに、Supabase の認証が%sときは、%s を返す",
    async (_name, error, status) => {
      const { deps } = createFake({ authErrors: { enroll: error } });

      expect(await startAddition(deps, TOKENS)).toEqual({ status });
    },
  );

  it("追加を終える操作で、形の違うコードは、Supabase の認証に送らず、間違いとして数えずに、invalid_code を返す", async () => {
    const { fake, deps } = createFake(adding);

    expect(
      await finishAddition(deps, TOKENS, "new-factor", MALFORMED_CODE),
    ).toEqual({ status: "invalid_code" });
    expect(fake.challengedFactorIds).toEqual([]);
    expect(fake.secondFactorFailures).toBe(0);
  });

  it.each([
    ["確認済みの手段を渡された", "factor-1"],
    ["始めた手段が残っていない", "removed-factor"],
  ])(
    "追加を終える操作で、%sときは、コードを送らず、間違いとして数えずに、restart を返す",
    async (_name, factorId) => {
      const { fake, deps } = createFake(adding);

      expect(await finishAddition(deps, TOKENS, factorId, RIGHT_CODE)).toEqual({
        status: "restart",
      });
      expect(fake.challengedFactorIds).toEqual([]);
      expect(fake.secondFactorFailures).toBe(0);
    },
  );

  it("追加を終える操作で、Supabase の認証が手段を見つけられないときは、間違いとして数えずに、restart を返す", async () => {
    const { fake, deps } = createFake({
      ...adding,
      authErrors: {
        challengeAndVerify: new AuthApiError(
          "Factor not found",
          404,
          "mfa_factor_not_found",
        ),
      },
    });

    expect(
      await finishAddition(deps, TOKENS, "new-factor", RIGHT_CODE),
    ).toEqual({ status: "restart" });
    expect(fake.secondFactorFailures).toBe(0);
  });

  it("追加を終える操作で、Supabase の認証が回数の制限で断ったときは、間違いとして数えずに、rate_limited を返す", async () => {
    const { fake, deps } = createFake({
      ...adding,
      authErrors: { challengeAndVerify: rateLimited() },
    });

    expect(
      await finishAddition(deps, TOKENS, "new-factor", RIGHT_CODE),
    ).toEqual({ status: "rate_limited" });
    expect(fake.secondFactorFailures).toBe(0);
  });
});

describe("削除の、残りの断る分岐(FR-244)", () => {
  it.each([
    [
      "消す手段が本人の確認済みの手段にない",
      twoFactors,
      "factor-x",
      "not_found",
    ],
    [
      "残る手段がない",
      {
        factors: [
          {
            id: "factor-1",
            status: "verified" as const,
            created_at: "2026-12-01",
          },
        ],
      },
      "factor-1",
      "last_factor",
    ],
  ])(
    "%sときは、パスワードを確かめずに、%s を返す",
    async (_name, state, factorId, status) => {
      const { fake, deps } = createFake(state);

      expect(
        await removeFactor(deps, TOKENS, factorId, PASSWORD, RIGHT_CODE),
      ).toEqual({ status });
      expect(fake.passwordChecks).toBe(0);
    },
  );

  it.each(["last_factor", "not_found"])(
    "確かめ直しのあとに、データベースが %s を返したときは、その結果と新しいトークンを返す",
    async (status) => {
      const { deps } = createFake({
        ...twoFactors,
        rpc: {
          account_remove_second_factor: () => ({
            data: { status },
            error: null,
          }),
        },
      });

      expect(
        await removeFactor(deps, TOKENS, "factor-2", PASSWORD, RIGHT_CODE),
      ).toEqual({ status, tokens: NEW_TOKENS });
    },
  );
});

// 追加と削除は、同じ確かめ直し(パスワードと、今の手段か残す手段のコード)を通る(FR-251)。
const reauthentications = [
  [
    "追加",
    (
      deps: Parameters<typeof reauthenticateForAddition>[0],
      password: string,
      code: string,
    ) => reauthenticateForAddition(deps, TOKENS, password, code),
  ],
  [
    "削除",
    (
      deps: Parameters<typeof removeFactor>[0],
      password: string,
      code: string,
    ) => removeFactor(deps, TOKENS, "factor-2", password, code),
  ],
] as const;

describe("追加と削除の確かめ直しの、残りの断る分岐(FR-251、AUTH-026、AUTH-028)", () => {
  it.each(reauthentications)(
    "%sの確かめ直しで、形の違うコードは、パスワードを確かめずに、failed を返す",
    async (_name, reauthenticate) => {
      const { fake, deps } = createFake(twoFactors);

      expect(await reauthenticate(deps, PASSWORD, MALFORMED_CODE)).toEqual({
        status: "failed",
      });
      expect(fake.passwordChecks).toBe(0);
      expect(fake.challengedFactorIds).toEqual([]);
    },
  );

  it.each(reauthentications)(
    "%sの確かめ直しで、パスワードが違うときは、パスワードの間違いを1回数え、コードを送らずに、failed を返す",
    async (_name, reauthenticate) => {
      const { fake, deps } = createFake(twoFactors);

      expect(await reauthenticate(deps, "wrong-password", RIGHT_CODE)).toEqual({
        status: "failed",
      });
      expect(fake.passwordFailures).toBe(1);
      expect(fake.challengedFactorIds).toEqual([]);
    },
  );

  it.each(reauthentications)(
    "%sの確かめ直しで、違うコードは、止める数に届かないときは、間違いを1回数え、failed を返す",
    async (_name, reauthenticate) => {
      const { fake, deps } = createFake(twoFactors);

      expect(await reauthenticate(deps, PASSWORD, WRONG_CODE)).toEqual({
        status: "failed",
      });
      expect(fake.secondFactorFailures).toBe(1);
    },
  );

  it.each(reauthentications)(
    "%sの確かめ直しで、Supabase の認証がパスワードの確かめを回数の制限で断ったときは、rate_limited を返す",
    async (_name, reauthenticate) => {
      const { fake, deps } = createFake({
        ...twoFactors,
        authErrors: { signInWithPassword: rateLimited() },
      });

      expect(await reauthenticate(deps, PASSWORD, RIGHT_CODE)).toEqual({
        status: "rate_limited",
      });
      expect(fake.passwordFailures).toBe(0);
    },
  );

  it.each(reauthentications)(
    "%sの確かめ直しで、Supabase の認証がコードの確かめを回数の制限で断ったときは、間違いとして数えずに、rate_limited を返す",
    async (_name, reauthenticate) => {
      const { fake, deps } = createFake({
        ...twoFactors,
        authErrors: { challengeAndVerify: rateLimited() },
      });

      expect(await reauthenticate(deps, PASSWORD, RIGHT_CODE)).toEqual({
        status: "rate_limited",
      });
      expect(fake.secondFactorFailures).toBe(0);
    },
  );
});
