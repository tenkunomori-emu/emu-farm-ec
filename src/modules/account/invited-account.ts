import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

// 招待への同意で、会員のアカウントを作るときの Supabase の認証のアカウント(生産者の招待。FR-003、FR-255、AUTH-019、AUTH-020)。
// パスワードを決める操作は、Next.js のアプリが、Supabase の認証の管理用の操作で行う(AUTH-020)。
// アカウントを会員にするのは、招待を持つモジュールのデータベースの関数である。会員にしなかったアカウントは、呼んだ側が消す。

type Db = SupabaseClient<Database>;

// 作った結果。
// created: アカウントを作った。
// member: そのメールアドレスの会員がいる(画面を開いたあとに会員になった)。会員のアカウントがある人の同意に切り替える。
// admin: そのメールアドレスの管理者がいる(FR-243)。
// retry_later: 退会や外したスタッフのアカウントが、まだ消えていない(AUTH-038)か、同じメールアドレスのアカウントが同時に作られた。
export type InvitedAccountResult =
  | { status: "created"; authUserId: string }
  | { status: "member" | "admin" | "retry_later" };

// メールアドレスのアカウントを、本人が決めたパスワードで作る。入口は、パスワードの長さを確かめてから呼ぶ(checkPassword)。
// 確認を待っている申し込みのアカウントがあれば、消してから作る(AUTH-019)。申し込みは、メールアドレスの持ち主でない人も送れ、
// その人が決めたパスワードを持つためである。
export async function createInvitedAccount(
  deps: { db: Db },
  email: string,
  password: string,
): Promise<InvitedAccountResult> {
  const { data: target, error } = await deps.db.rpc(
    "account_find_registration_target",
    { p_email: email },
  );
  if (error) {
    throw error;
  }
  switch (target.kind) {
    case "new":
      break;
    case "pending": {
      if (!target.auth_user_id) {
        throw new Error("確認を待っている申し込みに、アカウントがありません");
      }
      const { error: deleteError } = await deps.db.auth.admin.deleteUser(
        target.auth_user_id,
      );
      if (deleteError) {
        throw deleteError;
      }
      break;
    }
    case "member":
      return { status: "member" };
    case "admin":
      return { status: "admin" };
    case "withdrawing":
      return { status: "retry_later" };
    default:
      throw new Error(
        `メールアドレスを分けた結果が分かりません: ${target.kind}`,
      );
  }

  // メールアドレスの確認が済んだかどうかの正本は、会員の記録である(AUTH-004)。Supabase の認証の側は、確認済みで作る。
  const created = await deps.db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (created.error) {
    // 同じメールアドレスのアカウントが同時に作られたときは、決まったエラーで返るとは限らない(registration.ts と同じ)。
    // アカウントができたかを読み直し、できていれば、やり直してもらう。
    const { data: again, error: againError } = await deps.db.rpc(
      "account_find_registration_target",
      { p_email: email },
    );
    if (againError) {
      throw againError;
    }
    if (again.kind !== "new") {
      return { status: "retry_later" };
    }
    throw created.error;
  }
  return { status: "created", authUserId: created.data.user.id };
}

// 会員にしなかったアカウントを、その場で消す(FR-233 の「アカウントも作られない」)。
// 消せなかったときは、会員も管理者も指していないため、1時間ごとの処理が消す(AUTH-019、OPS-039)。そのため、誤りを投げない。
export async function deleteInvitedAccount(
  deps: { db: Db },
  authUserId: string,
): Promise<void> {
  const { error } = await deps.db.auth.admin.deleteUser(authUserId);
  if (error) {
    console.error("招待で作ったアカウントを消せなかった", error);
  }
}
