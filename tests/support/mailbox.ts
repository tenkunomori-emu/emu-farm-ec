// ローカルの Supabase のメールサーバー(Mailpit)に届いたメールを調べる道具。
// Supabase Auth が、自分でメールを送らないこと(基本設計書の AUTH-021)を確かめるために使う。
// サイトが送るメールは、置き換えたメール送信サービスで確かめ(TST-021)、この道具では確かめない。

const localHosts = ["127.0.0.1", "localhost"];

function requireLocalMailboxUrl(): string {
  const value = process.env.TEST_MAILBOX_URL;
  if (!value) {
    throw new Error(
      "環境変数 TEST_MAILBOX_URL が設定されていません。.env.example を見て、.env.local に設定してください",
    );
  }
  if (!localHosts.includes(new URL(value).hostname)) {
    throw new Error(
      "環境変数 TEST_MAILBOX_URL が、ローカルの Supabase を指していません。テストは、ローカルの Supabase でだけ動かします",
    );
  }
  return value;
}

// 宛先に届いたメールの件名を返す。届いていなければ、空の配列を返す。
// メールサーバーに接続できないときは、「届いていない」とせず、エラーにする。
export async function findLocalMails(recipient: string): Promise<string[]> {
  const url = new URL("/api/v1/search", requireLocalMailboxUrl());
  url.searchParams.set("query", `to:"${recipient}"`);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `ローカルのメールサーバーから、メールの一覧を読めませんでした(${response.status})`,
    );
  }
  const body = (await response.json()) as {
    messages: { Subject: string }[];
  };
  return body.messages.map((message) => message.Subject);
}
