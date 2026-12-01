// 最初のオーナーの管理者のアカウントを作る(要件定義書の FR-167)。
// オーナーがいないときだけ作れる。オーナーがいるときは、何も作らずに止まる。
// サイトを使い始めるときに、開発者が1回だけ実行する。作る手順は、操作手順書に書く(FR-167)。
//
// 使い方(リポジトリの直下で):
//   node --env-file=<環境の値のファイル> scripts/create-first-owner.mjs <オーナーのメールアドレス>
//   例(手元の Supabase): node --env-file=.env.local scripts/create-first-owner.mjs owner@example.com
//
// - 環境の値のファイルには、作る先の Supabase の SUPABASE_URL と SUPABASE_SECRET_KEY を置く。
//   検証環境と本番環境の値は、それぞれの Supabase のダッシュボードから写す。値のファイルは、コミットしない。
// - 実行すると、作る先の URL を表示し、パスワードを尋ねる。パスワードは、画面に表示せず、ログにも残さない。
//   8文字以上、72バイト以下にする(会員のパスワードと同じ決まり。src/modules/account/registration.ts の checkPassword)。
// - メールアドレスは、会員のアカウントとは別のものにする(基本設計書の AUTH-011)。
//   会員、確認を待っている申し込み、管理者のメールアドレスでは、作らない。
// - 作ったオーナーは、管理者のログイン(/admin/login)から、メールアドレスとパスワードでログインする。
//   2段階認証の手段は、最初のログインのときに登録する(FR-236、FR-247)。

import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

import { createClient } from "@supabase/supabase-js";

const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_BYTES = 72;

// 最初のオーナーを作る。結果の status は、次のどれか。
//   created: 作った。adminId は、作った管理者の id。
//   email_invalid、password_too_short、password_too_long: 入力が決まりに合わない。
//   email_in_use: メールアドレスが、会員、確認を待っている申し込み、管理者のどれかに使われている。
//   owner_exists: オーナーがいる。
// オーナーがいるときと、管理者の記録に失敗したときは、作った Supabase の認証のアカウントを消す。
export async function createFirstOwner({ db, email, password }) {
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    return { status: "email_invalid" };
  }
  if ([...password].length < PASSWORD_MIN_LENGTH) {
    return { status: "password_too_short" };
  }
  if (Buffer.byteLength(password, "utf8") > PASSWORD_MAX_BYTES) {
    return { status: "password_too_long" };
  }

  const { data: target, error: targetError } = await db.rpc(
    "account_find_registration_target",
    { p_email: normalized },
  );
  if (targetError) {
    throw targetError;
  }
  if (target.kind !== "new") {
    return { status: "email_in_use" };
  }

  const created = await db.auth.admin.createUser({
    email: normalized,
    password,
    email_confirm: true,
  });
  if (created.error) {
    throw created.error;
  }
  const authUserId = created.data.user.id;

  const { data: result, error } = await db.rpc("admin_create_first_owner", {
    p_auth_user_id: authUserId,
  });
  if (error || result !== "created") {
    await deleteAccount(db, authUserId);
    if (error) {
      throw error;
    }
    return { status: "owner_exists" };
  }

  const { data: admin, error: adminError } = await db
    .from("admins")
    .select("id")
    .eq("auth_user_id", authUserId)
    .single();
  if (adminError) {
    throw adminError;
  }
  return { status: "created", adminId: admin.id };
}

async function deleteAccount(db, authUserId) {
  const { error } = await db.auth.admin.deleteUser(authUserId);
  if (error) {
    console.error(
      `作った Supabase の認証のアカウント ${authUserId} を消せませんでした。ダッシュボードの Authentication → Users から消してください。`,
      error,
    );
  }
}

const messages = {
  email_invalid: "メールアドレスの形が正しくありません。",
  password_too_short: `パスワードは、${PASSWORD_MIN_LENGTH}文字以上にしてください。`,
  password_too_long: `パスワードは、${PASSWORD_MAX_BYTES}バイト以下にしてください。`,
  email_in_use:
    "このメールアドレスは、会員、確認を待っている申し込み、管理者のどれかに使われています。会員のアカウントとは別のメールアドレスを使ってください。",
  owner_exists:
    "オーナーがすでにいるため、作りませんでした。オーナーの引き継ぎは、管理者の画面で行います。",
};

// 画面に表示せずに、パスワードを1行読む。標準入力が端末でないとき(パイプで渡したとき)は、そのまま1行読む。
function readPassword(prompt) {
  return new Promise((resolve) => {
    const rl = createInterface({
      input: stdin,
      output: stdout,
      terminal: stdin.isTTY,
    });
    if (stdin.isTTY) {
      stdout.write(prompt);
      rl._writeToOutput = () => {};
    }
    rl.once("line", (line) => {
      rl.close();
      if (stdin.isTTY) {
        stdout.write("\n");
      }
      resolve(line);
    });
  });
}

async function main() {
  const email = process.argv[2];
  const url = process.env.SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SECRET_KEY ?? "";
  if (!email) {
    console.error(
      "使い方: node --env-file=<環境の値のファイル> scripts/create-first-owner.mjs <オーナーのメールアドレス>",
    );
    process.exit(1);
  }
  if (url === "" || key === "") {
    console.error(
      "SUPABASE_URL と SUPABASE_SECRET_KEY を、環境の値のファイルに置いてください。",
    );
    process.exit(1);
  }

  console.log(`作る先: ${url}`);
  const password = await readPassword("オーナーのパスワード: ");
  const db = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  const result = await createFirstOwner({ db, email, password });
  if (result.status !== "created") {
    console.error(messages[result.status]);
    process.exit(1);
  }
  console.log(
    "最初のオーナーを作りました。管理者のログイン(/admin/login)からログインしてください。",
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main();
}
