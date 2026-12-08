import { describe, expect, it, vi } from "vitest";

import type { SignedInAccount } from "../account";

import {
  changeFeeRate,
  getProducerDetail,
  listProducers,
  type ManagementDeps,
} from "./management";

// 管理者の画面の、生産者の一覧と詳細、率の変更(SCR-047、SCR-048。FR-015、FR-196、FR-279)の分岐を確かめる。
// データベースを置き換え、データベースの関数が返した結果を、画面に返す結果へ分ける処理を、1つずつ確かめる。
// データベースの関数が、実際にその結果を返すこと(オーナーだけが変えられること、記録が残ること、管理者だけが読めること)は、
// pgTAP のテスト(supabase/tests/database/producer_fee_rate.test.sql)と E2E テストで確かめている。

const PRODUCER_ID = "30000000-0000-4000-8000-000000000001";
const ACCESS_TOKEN = "access-token";

const admin: SignedInAccount = {
  sessionId: "10000000-0000-4000-8000-0000000000a1",
  authUserId: "00000000-0000-4000-8000-0000000000a1",
  email: "owner@example.com",
  emailKey: "\\x00",
  accountKind: "admin",
};

type RpcResult = { data: unknown; error: unknown };

// データベースの関数の呼び出しを置き換える。関数の名前ごとに結果を返し、呼ばれた引数を残す。
// supabase-js の rpc は、await でも .maybeSingle() でも結果を返すため、両方に答える。
function fakeDb(results: Record<string, RpcResult>) {
  const rpc = vi.fn((name: string) => {
    const result = results[name];
    if (!result) {
      throw new Error(`置き換えていない関数が呼ばれた: ${name}`);
    }
    const single = (): RpcResult => {
      if (result.error || !Array.isArray(result.data)) {
        return result;
      }
      return { data: result.data[0] ?? null, error: null };
    };
    return {
      maybeSingle: () => Promise.resolve(single()),
      then: (resolve: (value: RpcResult) => unknown) => resolve(result),
    };
  });
  return { rpc } as unknown as ManagementDeps["db"] & { rpc: typeof rpc };
}

function deps(
  options: {
    account?: SignedInAccount | null;
    db?: Record<string, RpcResult>;
    user?: Record<string, RpcResult>;
  } = {},
) {
  const db = fakeDb(options.db ?? {});
  const userDb = fakeDb(options.user ?? {});
  const createUserClient = vi.fn(() => userDb);
  const d: ManagementDeps = {
    db,
    createUserClient,
    getSignedInAccount: vi.fn(async () =>
      options.account === undefined ? admin : options.account,
    ),
  };
  return { deps: d, db, userDb, createUserClient };
}

const detailRow = {
  producer_id: PRODUCER_ID,
  email: "p1@example.com",
  terms_agreed_at: "2026-12-04T00:00:00+00:00",
  role_granted_at: "2026-12-04T00:00:00+00:00",
  removed_at: null,
  application_fee_percent: 15,
  stripe_account_id: null,
  stripe_payments_enabled: false,
  stripe_requirements_due: false,
  stripe_requirements_deadline: null,
  stripe_payouts_enabled: false,
  stripe_checked_at: null,
  viewer_is_owner: true,
};

// その人のログインの状態で読んだ生産者の詳細(オーナーが、役割のある生産者を開いたとき)。
const ownerDetail = {
  producer_get_detail: { data: [detailRow], error: null },
};

describe("listProducers", () => {
  it("その人のログインの状態で一覧を読み、空の列を null にして返す(FR-196)", async () => {
    const { deps: d, createUserClient } = deps({
      user: {
        producer_list_producers: {
          data: [
            {
              producer_id: PRODUCER_ID,
              email: null,
              role_granted_at: "2026-12-04T00:00:00+00:00",
              removed_at: "2026-12-08T00:00:00+00:00",
            },
          ],
          error: null,
        },
      },
    });

    await expect(listProducers(d, ACCESS_TOKEN)).resolves.toEqual([
      {
        id: PRODUCER_ID,
        email: null,
        roleGrantedAt: "2026-12-04T00:00:00+00:00",
        removedAt: "2026-12-08T00:00:00+00:00",
      },
    ]);
    expect(createUserClient).toHaveBeenCalledWith(ACCESS_TOKEN);
  });

  it("データベースが誤りを返したときは、投げる", async () => {
    const failure = new Error("失敗");
    const { deps: d } = deps({
      user: { producer_list_producers: { data: null, error: failure } },
    });

    await expect(listProducers(d, ACCESS_TOKEN)).rejects.toBe(failure);
  });
});

describe("getProducerDetail", () => {
  it("形の違う生産者の id では、データベースを呼ばずに null を返す", async () => {
    const { deps: d, userDb } = deps();

    await expect(
      getProducerDetail(d, ACCESS_TOKEN, "not-a-uuid"),
    ).resolves.toBeNull();
    expect(userDb.rpc).not.toHaveBeenCalled();
  });

  it("記録にない生産者と、ログインを終えた管理者でないときは、null を返し、率を変えた記録を読まない", async () => {
    const { deps: d, userDb } = deps({
      user: { producer_get_detail: { data: [], error: null } },
    });

    await expect(
      getProducerDetail(d, ACCESS_TOKEN, PRODUCER_ID),
    ).resolves.toBeNull();
    expect(userDb.rpc).toHaveBeenCalledTimes(1);
  });

  it("登録の情報と、率を変えた記録を返す(FR-196、FR-279)", async () => {
    const { deps: d } = deps({
      user: {
        producer_get_detail: { data: [detailRow], error: null },
        producer_list_fee_rate_changes: {
          data: [
            {
              changed_at: "2026-12-08T03:00:00+00:00",
              previous_percent: 15,
              new_percent: 12.5,
              changed_by_email: null,
            },
          ],
          error: null,
        },
      },
    });

    await expect(
      getProducerDetail(d, ACCESS_TOKEN, PRODUCER_ID),
    ).resolves.toEqual({
      id: PRODUCER_ID,
      email: "p1@example.com",
      termsAgreedAt: "2026-12-04T00:00:00+00:00",
      roleGrantedAt: "2026-12-04T00:00:00+00:00",
      removedAt: null,
      applicationFeePercent: 15,
      stripe: {
        accountId: null,
        paymentsEnabled: false,
        requirementsDue: false,
        requirementsDeadline: null,
        payoutsEnabled: false,
        checkedAt: null,
      },
      viewerIsOwner: true,
      feeRateChanges: [
        {
          changedAt: "2026-12-08T03:00:00+00:00",
          previousPercent: 15,
          newPercent: 12.5,
          changedByEmail: null,
        },
      ],
    });
  });

  it("データベースが誤りを返したときは、投げる", async () => {
    const failure = new Error("失敗");
    const detailFailure = deps({
      user: { producer_get_detail: { data: null, error: failure } },
    });
    await expect(
      getProducerDetail(detailFailure.deps, ACCESS_TOKEN, PRODUCER_ID),
    ).rejects.toBe(failure);

    const changesFailure = deps({
      user: {
        producer_get_detail: { data: [detailRow], error: null },
        producer_list_fee_rate_changes: { data: null, error: failure },
      },
    });
    await expect(
      getProducerDetail(changesFailure.deps, ACCESS_TOKEN, PRODUCER_ID),
    ).rejects.toBe(failure);
  });
});

describe("changeFeeRate", () => {
  it("この画面が管理者のログインの状態でないときは、データベースを呼ばずに断る", async () => {
    for (const account of [
      null,
      { ...admin, accountKind: "member" as const },
    ]) {
      const { deps: d, db } = deps({ account });

      await expect(
        changeFeeRate(d, ACCESS_TOKEN, PRODUCER_ID, "12.5"),
      ).resolves.toEqual({ status: "not_signed_in" });
      expect(db.rpc).not.toHaveBeenCalled();
    }
  });

  it("範囲の外と、形の違う率は、データベースを呼ばずに断る", async () => {
    for (const input of ["100", "-1", "12.345", "", "abc"]) {
      const { deps: d, db } = deps();

      await expect(
        changeFeeRate(d, ACCESS_TOKEN, PRODUCER_ID, input),
      ).resolves.toEqual({ status: "invalid_percent" });
      expect(db.rpc).not.toHaveBeenCalled();
    }
  });

  it("形の違う生産者の id は、データベースを呼ばずに not_found を返す", async () => {
    const { deps: d, db } = deps();

    await expect(
      changeFeeRate(d, ACCESS_TOKEN, "not-a-uuid", "12.5"),
    ).resolves.toEqual({ status: "not_found" });
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("この画面のログインの状態と、数に直した率で、管理用の鍵の関数を呼ぶ", async () => {
    const {
      deps: d,
      db,
      userDb,
    } = deps({
      db: { producer_change_fee_rate: { data: "changed", error: null } },
      user: ownerDetail,
    });

    await expect(
      changeFeeRate(d, ACCESS_TOKEN, PRODUCER_ID, " 1２.５ "),
    ).resolves.toEqual({ status: "changed" });
    expect(db.rpc).toHaveBeenCalledWith("producer_change_fee_rate", {
      p_session_id: admin.sessionId,
      p_auth_user_id: admin.authUserId,
      p_producer_id: PRODUCER_ID,
      p_percent: 12.5,
    });
    expect(userDb.rpc).toHaveBeenCalledWith("producer_get_detail", {
      p_producer_id: PRODUCER_ID,
    });
  });

  it.each(["unchanged", "invalid_percent", "not_found", "removed"] as const)(
    "データベースの関数が %s を返したときは、そのまま返す",
    async (status) => {
      const { deps: d } = deps({
        db: { producer_change_fee_rate: { data: status, error: null } },
        user: ownerDetail,
      });

      await expect(
        changeFeeRate(d, ACCESS_TOKEN, PRODUCER_ID, "12.5"),
      ).resolves.toEqual({ status });
    },
  );

  it("その人のログインの状態で読んだ詳細が、オーナーでないときは、書き込みの関数を呼ばずに断る(FR-015)", async () => {
    const { deps: d, db } = deps({
      user: {
        producer_get_detail: {
          data: [{ ...detailRow, viewer_is_owner: false }],
          error: null,
        },
      },
    });

    await expect(
      changeFeeRate(d, ACCESS_TOKEN, PRODUCER_ID, "12.5"),
    ).resolves.toEqual({ status: "not_owner" });
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("その人のログインの状態で詳細を読めない(記録にない生産者か、管理者でない)ときは、書き込みの関数を呼ばずに not_found を返す", async () => {
    const { deps: d, db } = deps({
      user: { producer_get_detail: { data: [], error: null } },
    });

    await expect(
      changeFeeRate(d, ACCESS_TOKEN, PRODUCER_ID, "12.5"),
    ).resolves.toEqual({ status: "not_found" });
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("役割が外れた生産者は、書き込みの関数を呼ばずに removed を返す", async () => {
    const { deps: d, db } = deps({
      user: {
        producer_get_detail: {
          data: [{ ...detailRow, removed_at: "2026-12-08T00:00:00+00:00" }],
          error: null,
        },
      },
    });

    await expect(
      changeFeeRate(d, ACCESS_TOKEN, PRODUCER_ID, "12.5"),
    ).resolves.toEqual({ status: "removed" });
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("詳細を読む呼び出しが誤りを返したときは、投げる", async () => {
    const failure = new Error("失敗");
    const { deps: d, db } = deps({
      user: { producer_get_detail: { data: null, error: failure } },
    });

    await expect(
      changeFeeRate(d, ACCESS_TOKEN, PRODUCER_ID, "12.5"),
    ).rejects.toBe(failure);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("データベースの関数が断ったとき(オーナーでない)は、not_owner を返す(FR-015)", async () => {
    const { deps: d } = deps({
      db: { producer_change_fee_rate: { data: "rejected", error: null } },
      user: ownerDetail,
    });

    await expect(
      changeFeeRate(d, ACCESS_TOKEN, PRODUCER_ID, "12.5"),
    ).resolves.toEqual({ status: "not_owner" });
  });

  it("データベースの関数が誤りか、分からない結果を返したときは、投げる", async () => {
    const failure = new Error("失敗");
    const failed = deps({
      db: { producer_change_fee_rate: { data: null, error: failure } },
      user: ownerDetail,
    });
    await expect(
      changeFeeRate(failed.deps, ACCESS_TOKEN, PRODUCER_ID, "12.5"),
    ).rejects.toBe(failure);

    const unknown = deps({
      db: { producer_change_fee_rate: { data: "other", error: null } },
      user: ownerDetail,
    });
    await expect(
      changeFeeRate(unknown.deps, ACCESS_TOKEN, PRODUCER_ID, "12.5"),
    ).rejects.toThrow("率を変えた結果が分かりません: other");
  });
});
