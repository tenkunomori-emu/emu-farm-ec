import { describe, expect, it, vi } from "vitest";

import {
  type AdminRemovalDeps,
  listProducerSecondFactorRemovals,
  removeProducerSecondFactors,
} from "./admin-second-factor-removal";
import type { SignedInAccount } from "./password-reconfirm";

// 管理者が、生産者の2段階認証の手段の登録をすべて消す操作(SCR-048。FR-234、FR-245、FR-254)の分岐を確かめる。
// データベースを置き換え、データベースの関数が返した結果を、画面に返す結果へ分ける処理を、1つずつ確かめる。
// データベースの関数が、実際にその結果を返すこと(管理者だけが消せること、手段とログインの状態が消え、記録と知らせが残ること)は、
// pgTAP のテスト(supabase/tests/database/admin_remove_second_factors.test.sql)と、
// 結合テスト(tests/integration/admin-second-factor-removal.test.ts)で確かめている。

const PRODUCER_ID = "30000000-0000-4000-8000-000000000001";
const NOTIFICATION_ID = "60000000-0000-4000-8000-000000000001";
const ACCESS_TOKEN = "access-token";

const admin: SignedInAccount = {
  sessionId: "10000000-0000-4000-8000-0000000000b1",
  authUserId: "00000000-0000-4000-8000-0000000000b1",
  email: "staff@example.com",
  emailKey: "\\x00",
  accountKind: "admin",
};

type RpcResult = { data: unknown; error: unknown };

// データベースの関数の呼び出しを置き換える。結果を返し、呼ばれた名前と引数を残す。
function fakeDb(result?: RpcResult) {
  const rpc = vi.fn((name: string) => {
    if (!result) {
      throw new Error(`置き換えていない関数が呼ばれた: ${name}`);
    }
    return Promise.resolve(result);
  });
  return { rpc } as unknown as AdminRemovalDeps["db"] & { rpc: typeof rpc };
}

function deps(
  options: {
    account?: SignedInAccount | null;
    db?: RpcResult;
    user?: RpcResult;
  } = {},
) {
  const db = fakeDb(options.db);
  const userDb = fakeDb(options.user);
  const createUserClient = vi.fn(() => userDb);
  const d: AdminRemovalDeps = {
    db,
    createUserClient,
    getSignedInAccount: vi.fn(async () =>
      options.account === undefined ? admin : options.account,
    ),
  };
  return { deps: d, db, userDb, createUserClient };
}

function completion(status: string, notificationIds: string[] | null = []) {
  return { data: { status, notification_ids: notificationIds }, error: null };
}

describe("removeProducerSecondFactors", () => {
  it("ログインを終えた画面でないときは、データベースを呼ばずに断る", async () => {
    const { deps: d, db } = deps({ account: null });

    expect(
      await removeProducerSecondFactors(d, ACCESS_TOKEN, PRODUCER_ID),
    ).toEqual({ status: "not_signed_in" });
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("会員(生産者の本人を含む)の画面からは、データベースを呼ばずに断る(FR-234)", async () => {
    const { deps: d, db } = deps({
      account: { ...admin, accountKind: "member" },
    });

    expect(
      await removeProducerSecondFactors(d, ACCESS_TOKEN, PRODUCER_ID),
    ).toEqual({ status: "not_signed_in" });
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("形の違う生産者の id は、データベースを呼ばずに not_producer を返す", async () => {
    const { deps: d, db } = deps();

    expect(
      await removeProducerSecondFactors(d, ACCESS_TOKEN, "not-a-uuid"),
    ).toEqual({ status: "not_producer" });
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("この画面のログインの状態と、生産者の id で、管理用の鍵の関数を呼び、消したときは、知らせの id を返す(FR-228、FR-234)", async () => {
    const { deps: d, db } = deps({
      db: completion("removed", [NOTIFICATION_ID]),
    });

    expect(
      await removeProducerSecondFactors(d, ACCESS_TOKEN, PRODUCER_ID),
    ).toEqual({ status: "removed", notificationIds: [NOTIFICATION_ID] });
    expect(d.getSignedInAccount).toHaveBeenCalledWith(ACCESS_TOKEN);
    expect(db.rpc).toHaveBeenCalledWith("account_admin_remove_second_factors", {
      p_session_id: admin.sessionId,
      p_auth_user_id: admin.authUserId,
      p_producer_id: PRODUCER_ID,
    });
  });

  it("消したのに、知らせの id が空のときは、空の一覧を返す", async () => {
    const { deps: d } = deps({ db: completion("removed", null) });

    expect(
      await removeProducerSecondFactors(d, ACCESS_TOKEN, PRODUCER_ID),
    ).toEqual({ status: "removed", notificationIds: [] });
  });

  it("確認済みの手段がないときは、no_factors を返す", async () => {
    const { deps: d } = deps({ db: completion("no_factors") });

    expect(
      await removeProducerSecondFactors(d, ACCESS_TOKEN, PRODUCER_ID),
    ).toEqual({ status: "no_factors" });
  });

  it("相手が、役割のある生産者でないときは、not_producer を返す(FR-234)", async () => {
    const { deps: d } = deps({ db: completion("not_producer") });

    expect(
      await removeProducerSecondFactors(d, ACCESS_TOKEN, PRODUCER_ID),
    ).toEqual({ status: "not_producer" });
  });

  it("データベースの関数が断ったとき(ログインを終えた管理者でない)は、not_signed_in を返す(FR-234)", async () => {
    const { deps: d } = deps({ db: completion("rejected") });

    expect(
      await removeProducerSecondFactors(d, ACCESS_TOKEN, PRODUCER_ID),
    ).toEqual({ status: "not_signed_in" });
  });

  it("データベースの関数が誤りか、分からない結果を返したときは、投げる", async () => {
    const failed = deps({ db: { data: null, error: new Error("db") } });
    await expect(
      removeProducerSecondFactors(failed.deps, ACCESS_TOKEN, PRODUCER_ID),
    ).rejects.toThrow("db");

    const unknown = deps({ db: completion("unknown") });
    await expect(
      removeProducerSecondFactors(unknown.deps, ACCESS_TOKEN, PRODUCER_ID),
    ).rejects.toThrow("手段の登録をすべて消した結果が分かりません: unknown");
  });
});

describe("listProducerSecondFactorRemovals", () => {
  it("その人のログインの状態で記録を読み、空の列を null にして返す(FR-254)", async () => {
    const {
      deps: d,
      userDb,
      createUserClient,
    } = deps({
      user: {
        data: [
          {
            removed_at: "2026-12-08T05:00:00+00:00",
            removed_by_email: "staff@example.com",
          },
          { removed_at: "2026-12-07T05:00:00+00:00", removed_by_email: null },
        ],
        error: null,
      },
    });

    expect(
      await listProducerSecondFactorRemovals(d, ACCESS_TOKEN, PRODUCER_ID),
    ).toEqual([
      {
        removedAt: "2026-12-08T05:00:00+00:00",
        removedByEmail: "staff@example.com",
      },
      { removedAt: "2026-12-07T05:00:00+00:00", removedByEmail: null },
    ]);
    expect(createUserClient).toHaveBeenCalledWith(ACCESS_TOKEN);
    expect(userDb.rpc).toHaveBeenCalledWith(
      "account_list_producer_second_factor_removals",
      { p_producer_id: PRODUCER_ID },
    );
  });

  it("形の違う生産者の id では、データベースを呼ばずに空の一覧を返す", async () => {
    const { deps: d, createUserClient } = deps();

    expect(
      await listProducerSecondFactorRemovals(d, ACCESS_TOKEN, "not-a-uuid"),
    ).toEqual([]);
    expect(createUserClient).not.toHaveBeenCalled();
  });

  it("データベースが誤りを返したときは、投げる", async () => {
    const { deps: d } = deps({ user: { data: null, error: new Error("db") } });

    await expect(
      listProducerSecondFactorRemovals(d, ACCESS_TOKEN, PRODUCER_ID),
    ).rejects.toThrow("db");
  });
});
