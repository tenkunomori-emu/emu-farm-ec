import { currentLoginStatus } from "./login";
import { sessionIdOf } from "./login-cookie";
import { loginThrottleKey, toByteaHex } from "./login-throttle";
import type { SecondFactorDeps } from "./second-factor";

// ログインを終えた人に、パスワードをもう一度入れてもらって本人を確かめる処理。
// 2段階認証の手段の追加と削除(FR-251)と、会員の退会(AUTH-045)で使う。

export type ReconfirmDeps = Pick<
  SecondFactorDeps,
  "createAuthClient" | "db" | "createUserClient" | "linkTokenSecret"
>;

// ログインを終えた画面の、その人。emailKey は、ログインの制限の記録の鍵(AUTH-026)。
export type SignedInAccount = {
  sessionId: string;
  authUserId: string;
  email: string;
  emailKey: string;
  accountKind: "member" | "admin";
};

// この画面が、ログインを終えた(2段階認証が要る人は、2段階目も終えた)ログインの状態なら、その人を返す。
export async function findSignedInAccount(
  deps: ReconfirmDeps,
  accessToken: string,
): Promise<SignedInAccount | null> {
  const loginStatus = await currentLoginStatus(deps, accessToken);
  if (loginStatus?.status !== "signed_in") {
    return null;
  }
  const sessionId = sessionIdOf(accessToken);
  if (!sessionId) {
    return null;
  }
  // アクセストークンの署名は、上の確かめで、データベースの口が確かめている。
  const { data, error } = await deps.db.auth.getUser(accessToken);
  if (error) {
    if (error.status === 401 || error.status === 403) {
      return null;
    }
    throw error;
  }
  const email = data.user.email;
  if (!email) {
    return null;
  }
  return {
    sessionId,
    authUserId: data.user.id,
    email,
    emailKey: toByteaHex(
      loginThrottleKey(deps.linkTokenSecret, email.toLowerCase()),
    ),
    accountKind: loginStatus.accountKind,
  };
}

// パスワードの間違いが続いて、止めている間(AUTH-026)でなければ true を返す。
export async function isPasswordAllowed(
  deps: ReconfirmDeps,
  emailKey: string,
): Promise<boolean> {
  const { data, error } = await deps.db.rpc("account_login_allowed", {
    p_email_key: emailKey,
  });
  if (error) {
    throw error;
  }
  return data;
}

// パスワードを確かめる。ok のときは、パスワードの間違いの数を0に戻す(AUTH-026)。
// 別の Supabase の認証のクライアントでログインして確かめ、できたログインの状態は、その場で終わらせる。
// 呼ぶ前に、isPasswordAllowed で、止めている間でないことを確かめる。
export async function reconfirmPassword(
  deps: ReconfirmDeps,
  account: SignedInAccount,
  password: string,
): Promise<"ok" | "failed" | "rate_limited"> {
  const auth = deps.createAuthClient();
  const { data, error } = await auth.auth.signInWithPassword({
    email: account.email,
    password,
  });
  if (error) {
    if (error.status === 429) {
      return "rate_limited";
    }
    // 400: パスワードが違う(invalid_credentials)。
    if (error.status === 400) {
      const { error: failureError } = await deps.db.rpc(
        "account_record_login_failure",
        { p_email_key: account.emailKey },
      );
      if (failureError) {
        throw failureError;
      }
      return "failed";
    }
    throw error;
  }

  // 確かめるためにできたログインの状態は、記録せず(AUTH-029)、その場で終わらせる。
  // 終わらせられなくても、記録にないログインの状態は受け付けない(AUTH-030)。
  const { error: signOutError } = await auth.auth.admin.signOut(
    data.session.access_token,
    "local",
  );
  if (signOutError) {
    console.error(
      "確かめ直しのログインの状態を終わらせられなかった",
      signOutError,
    );
  }
  if (data.user.id !== account.authUserId) {
    throw new Error("確かめ直しで、別のアカウントにログインしました");
  }

  // 2段階認証が要る人の、再設定のあとの印は残る(account_record_login_success。AUTH-027)。
  const { error: successError } = await deps.db.rpc(
    "account_record_login_success",
    { p_email_key: account.emailKey, p_auth_user_id: account.authUserId },
  );
  if (successError) {
    console.error("ログインの制限の記録を戻せなかった", successError);
  }
  return "ok";
}
