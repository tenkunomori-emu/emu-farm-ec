import {
  findSignedInAccount,
  isPasswordAllowed,
  type ReconfirmDeps,
  reconfirmPassword,
} from "./password-reconfirm";

// 会員の退会(SCR-031。FR-157、FR-161、NFR-008。基本設計書の AUTH-031、AUTH-034、AUTH-038、AUTH-045)。
// 作りの決定は、Issue #265 の「補足」にある。
// パスワードを入れ直してもらって本人を確かめ(AUTH-045)、データベースの関数1つ(account_withdraw_member)で退会を書き込み、
// そのあと Supabase の認証のアカウントを消す(AUTH-034)。消せなかったアカウントは、1時間ごとの処理が消し直す
// (cleanup.ts の deleteWithdrawnAccounts。AUTH-038)。退会の知らせのメールは送らない。

export type WithdrawalDeps = ReconfirmDeps;

// 退会の結果。
// withdrawn: 退会した。入口は、ログインの Cookie を消し、完了のページへ移す。
// failed: パスワードが違う。
// locked: パスワードの間違いが続いたため、止めている(AUTH-026)。
// rate_limited: Supabase の認証が、同じ送り元からの続けての求めを止めた。
// not_signed_in: この画面は、ログインを終えた会員のログインの状態ではない(ほかの画面で退会した、などを含む)。
// not_allowed: 退会できない(生産者の役割を持つ会員。TRN-041、FR-159。生産者の退会は、機能を作る順の「入金の画面と不審請求」のあとに作る)。
export type WithdrawalResult = {
  status:
    | "withdrawn"
    | "failed"
    | "locked"
    | "rate_limited"
    | "not_signed_in"
    | "not_allowed";
};

export async function withdrawMember(
  deps: WithdrawalDeps,
  accessToken: string,
  password: string,
): Promise<WithdrawalResult> {
  const account = await findSignedInAccount(deps, accessToken);
  if (!account || account.accountKind !== "member") {
    return { status: "not_signed_in" };
  }
  if (!(await isPasswordAllowed(deps, account.emailKey))) {
    return { status: "locked" };
  }
  const passwordCheck = await reconfirmPassword(deps, account, password);
  if (passwordCheck !== "ok") {
    return { status: passwordCheck };
  }

  const { data, error } = await deps.db.rpc("account_withdraw_member", {
    p_session_id: account.sessionId,
    p_auth_user_id: account.authUserId,
    p_email_key: account.emailKey,
  });
  if (error) {
    throw error;
  }
  switch (data) {
    case "withdrawn":
      break;
    case "not_allowed":
      return { status: "not_allowed" };
    case "rejected":
      return { status: "not_signed_in" };
    default:
      throw new Error(`退会の結果が分かりません: ${data}`);
  }

  // 退会の書き込みは済んでいるため、アカウントを消せなくても、退会は終わっている(ログインはもうできない。AUTH-030)。
  // 消せなかったアカウントは、1時間ごとの処理が消し直す(AUTH-038)。
  const { error: deleteError } = await deps.db.auth.admin.deleteUser(
    account.authUserId,
  );
  if (deleteError && deleteError.status !== 404) {
    console.error(
      `退会した会員のアカウント ${account.authUserId} を消せなかった`,
      deleteError,
    );
  }
  return { status: "withdrawn" };
}
