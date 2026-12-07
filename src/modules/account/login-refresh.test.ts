import {
  AuthApiError,
  AuthRetryableFetchError,
  type AuthError,
} from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type LoginDeps, refreshLogin } from "./login";

// アクセストークンの更新の結果の分け方(基本設計書の AUTH-047)を、Supabase の認証を置き換えて確かめる。
// Supabase の認証が実際に返すエラーコードは、src/modules/account/login.test.ts が、ローカルの Supabase で確かめる。

type RefreshResponse = {
  data: { session: { access_token: string; refresh_token: string } | null };
  error: AuthError | null;
};

function depsReturning(
  response: RefreshResponse,
): Pick<LoginDeps, "createAuthClient"> {
  return {
    createAuthClient: () =>
      ({
        auth: { refreshSession: async () => response },
      }) as unknown as ReturnType<LoginDeps["createAuthClient"]>,
  };
}

function failing(error: AuthError): Pick<LoginDeps, "createAuthClient"> {
  return depsReturning({ data: { session: null }, error });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("refreshLogin の結果の分け方(AUTH-047)", () => {
  it("新しいトークンが返ったときは、refreshed と新しいトークンを返す", async () => {
    const deps = depsReturning({
      data: { session: { access_token: "new-access", refresh_token: "new" } },
      error: null,
    });

    expect(await refreshLogin(deps, "old")).toEqual({
      status: "refreshed",
      tokens: { accessToken: "new-access", refreshToken: "new" },
    });
  });

  it.each([
    "refresh_token_not_found",
    "refresh_token_already_used",
    "validation_failed",
    "session_not_found",
    "session_expired",
  ])(
    "エラーコードが %s のときは、ステータスコードによらず、invalid を返す",
    async (code) => {
      // ステータスコードは、今の Supabase の認証が返す 400 ではない値にする。判断に使わないことを確かめるためである。
      const deps = failing(new AuthApiError("断った", 422, code));

      expect(await refreshLogin(deps, "old")).toEqual({ status: "invalid" });
    },
  );

  it.each([
    ["同じ時の更新(conflict)", new AuthApiError("同時の更新", 409, "conflict")],
    [
      "更新が多すぎる(over_request_rate_limit)",
      new AuthApiError("多すぎる", 429, "over_request_rate_limit"),
    ],
    [
      "invalid にしないエラーコード(bad_json、400)",
      new AuthApiError("読めない", 400, "bad_json"),
    ],
    [
      "invalid にしないエラーコード(no_authorization、401)",
      new AuthApiError("鍵がない", 401, "no_authorization"),
    ],
    [
      "エラーコードのないエラー(400)",
      new AuthApiError("エラーコードなし", 400, undefined),
    ],
    [
      "エラーコードのないエラー(404)",
      new AuthApiError("エラーコードなし", 404, undefined),
    ],
    [
      "Supabase の認証のエラー(503)",
      new AuthRetryableFetchError("止まっている", 503),
    ],
    ["Supabase の認証に届かない", new AuthRetryableFetchError("届かない", 0)],
  ])("%s のときは、unavailable を返す", async (_name, error) => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await refreshLogin(failing(error), "old")).toEqual({
      status: "unavailable",
    });
  });

  it("エラーも新しいトークンも返らないときは、unavailable を返す", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const deps = depsReturning({ data: { session: null }, error: null });

    expect(await refreshLogin(deps, "old")).toEqual({ status: "unavailable" });
  });
});
