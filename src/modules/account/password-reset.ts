import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

import { createLinkToken, hashLinkToken } from "./link-token";
import {
  createResetMarker,
  hashResetMarker,
  loginThrottleKey,
  toByteaHex,
} from "./login-throttle";

// パスワードの再設定(FR-149〜FR-152、FR-246。基本設計書の AUTH-016〜AUTH-018、AUTH-020、AUTH-027、AUTH-031)。
// 入口は、メールアドレスの形を確かめ、どの場合も同じ表示を返してから、申し込みの処理(requestPasswordReset)を行う。
// 画面の表示と応答の時間で、登録されているメールアドレスかどうかを見分けられないようにするためである(FR-152)。

type Db = SupabaseClient<Database>;

// 再設定のリンクの期限(AUTH-016、NFR-002)。
const LINK_LIFETIME_MS = 60 * 60 * 1000;

// リンクの値は、HMAC-SHA256 を base64url で表した43文字である(link-token.ts)。
const LINK_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export type PasswordResetRequestDeps = {
  db: Db;
  linkTokenSecret: string;
  now: () => Date;
  newId: () => string;
};

// 再設定の申し込みを処理し、送る知らせの id を返す。送る知らせがないときは、null を返す。
// 送るのは、退会していない会員と、外されていない管理者のメールアドレスのときだけである(FR-149)。
// 確認を待っている申し込み、新しいメールアドレス、退会の途中のメールアドレスには、何も送らない。
// もう一度申し込むと、前のリンクは使えなくなる(AUTH-018)。
export async function requestPasswordReset(
  deps: PasswordResetRequestDeps,
  email: string,
): Promise<string | null> {
  const { data: target, error } = await deps.db.rpc(
    "account_find_registration_target",
    { p_email: email },
  );
  if (error) {
    throw error;
  }
  if (
    (target.kind !== "member" && target.kind !== "admin") ||
    !target.auth_user_id
  ) {
    return null;
  }

  const linkId = deps.newId();
  const notificationId = deps.newId();
  const tokenHash = hashLinkToken(
    createLinkToken(deps.linkTokenSecret, linkId),
  );
  const { data: recorded, error: recordError } = await deps.db.rpc(
    "account_record_password_reset",
    {
      p_auth_user_id: target.auth_user_id,
      p_link_id: linkId,
      p_token_hash: toByteaHex(tokenHash),
      p_expires_at: new Date(
        deps.now().getTime() + LINK_LIFETIME_MS,
      ).toISOString(),
      p_notification_id: notificationId,
    },
  );
  if (recordError) {
    throw recordError;
  }
  // 分けたあとに退会した会員と、外されたスタッフには、記録しない。
  return recorded ? notificationId : null;
}

// usable: 使える。used: 使った、または、新しいリンクで使えなくなった。expired: 期限を過ぎた。not_found: リンクがない。
export type PasswordResetLinkStatus =
  "usable" | "used" | "expired" | "not_found";

const linkStatuses: readonly PasswordResetLinkStatus[] = [
  "usable",
  "used",
  "expired",
  "not_found",
];

// 新しいパスワードを決めるページ(SCR-027)を開いたときに、リンクが使えるかを確かめる。
// リンクを使ったことにはしない(AUTH-017)。
export async function checkPasswordResetLink(
  deps: { db: Db },
  token: string,
): Promise<PasswordResetLinkStatus> {
  if (!LINK_TOKEN_PATTERN.test(token)) {
    return "not_found";
  }
  const { data, error } = await deps.db.rpc(
    "account_check_password_reset_link",
    { p_token_hash: toByteaHex(hashLinkToken(token)) },
  );
  if (error) {
    throw error;
  }
  const status = linkStatuses.find((s) => s === data);
  if (!status) {
    throw new Error(`再設定のリンクの確かめの結果が分かりません: ${data}`);
  }
  return status;
}

export type PasswordResetDeps = {
  db: Db;
  linkTokenSecret: string;
};

// 再設定した人のアカウントの種類。再設定を終えたブラウザの印を届ける入口と、ページのリンクの先を決める(AUTH-027、SCR-026)。
export type PasswordResetAccountKind = "member" | "admin";

// reset: 再設定した。marker は、再設定を終えたブラウザに渡す印である(AUTH-027)。
export type PasswordResetResult =
  | { status: "reset"; marker: string; accountKind: PasswordResetAccountKind }
  | { status: "used" | "expired" | "not_found" };

// 新しいパスワードを決めたときに呼ぶ(SCR-027)。パスワードの長さは、入口が確かめてから渡す(checkPassword)。
// 1. リンクを使ったことにし、その人のログインの状態を、すべて終わらせる(FR-150、FR-246、AUTH-031)。
// 2. パスワードを、Supabase の認証の管理用の操作で変える(AUTH-020)。
// 3. その人のログインの状態を、もう一度すべて終わらせ、ログインの制限の数を0に戻し、印を記録する(FR-246、AUTH-027)。
//    1と2の間は前のパスワードが使えるため、その間にできたログインの状態も、ここで終わらせる。
// 2が失敗したときは、パスワードは変わらず、リンクは使ったままになる。本人は、もう一度申し込む。
// 3が失敗したときは、例外を投げる。パスワードは変わっているが、1と2の間のログインの状態が残ることがあるため、成功とはしない。
// パスワードは、データベースにも、ログにも残さない(AUTH-020)。
export async function resetPassword(
  deps: PasswordResetDeps,
  token: string,
  password: string,
): Promise<PasswordResetResult> {
  if (!LINK_TOKEN_PATTERN.test(token)) {
    return { status: "not_found" };
  }
  const { data: claim, error } = await deps.db.rpc(
    "account_claim_password_reset",
    { p_token_hash: toByteaHex(hashLinkToken(token)) },
  );
  if (error) {
    throw error;
  }
  switch (claim.status) {
    case "used":
    case "expired":
    case "not_found":
      return { status: claim.status };
    case "claimed":
      break;
    default:
      throw new Error(
        `再設定のリンクを使った結果が分かりません: ${claim.status}`,
      );
  }
  if (!claim.auth_user_id || !claim.email) {
    throw new Error("再設定のリンクを使った結果に、アカウントがありません");
  }
  const accountKind = claim.account_kind;
  if (accountKind !== "member" && accountKind !== "admin") {
    throw new Error(
      `再設定のリンクを使った結果の、アカウントの種類が分かりません: ${accountKind}`,
    );
  }

  const { error: updateError } = await deps.db.auth.admin.updateUserById(
    claim.auth_user_id,
    { password },
  );
  if (updateError) {
    throw updateError;
  }

  const marker = createResetMarker();
  const { error: finishError } = await deps.db.rpc(
    "account_finish_password_reset",
    {
      p_auth_user_id: claim.auth_user_id,
      p_email_key: toByteaHex(
        loginThrottleKey(deps.linkTokenSecret, claim.email.toLowerCase()),
      ),
      p_marker_hash: toByteaHex(hashResetMarker(marker)),
    },
  );
  if (finishError) {
    throw finishError;
  }
  return { status: "reset", marker, accountKind };
}
