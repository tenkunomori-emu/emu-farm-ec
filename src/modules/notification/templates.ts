// メールの文面(基本設計書の SYS-040)。日本語で書き、「入れる中身」とサイトのページへのリンクのほかは入れない(IF-055)。
// 送り直しでも同じ中身になるように、日時など、送るたびに変わる値は入れない(IF-105)。

export type Mail = { to: string; subject: string; text: string };

const siteName = "天空の森エミュー牧場";

// 登録の確認(IF-084)。
export function registrationConfirmationMail(
  to: string,
  confirmUrl: string,
): Mail {
  return {
    to,
    subject: `【${siteName}】会員の登録の確認`,
    text: [
      `${siteName}の会員の登録のお申し込みを受け付けました。`,
      "",
      "次のリンクを開き、表示されたページで「登録を完了する」を押すと、登録が完了します。",
      "リンクの期限は、お申し込みから1時間です。",
      "",
      confirmUrl,
      "",
      "期限を過ぎたときは、もう一度お申し込みください。",
      "このメールに心当たりがない場合は、何もせずに削除してください。「登録を完了する」を押さなければ、登録されません。",
    ].join("\n"),
  };
}

// パスワードの再設定(IF-087)。
export function passwordResetMail(to: string, resetUrl: string): Mail {
  return {
    to,
    subject: `【${siteName}】パスワードの再設定`,
    text: [
      `${siteName}のパスワードの再設定のお申し込みを受け付けました。`,
      "",
      "次のリンクを開き、表示されたページで新しいパスワードを決めてください。",
      "リンクの期限は、お申し込みから1時間です。リンクは一度だけ使えます。",
      "",
      resetUrl,
      "",
      "期限を過ぎたときは、ログインのページから、もう一度お申し込みください。",
      "このメールに心当たりがない場合は、何もせずに削除してください。パスワードは変わりません。",
    ].join("\n"),
  };
}

// 会員に登録できない知らせ(IF-085)。管理者のアカウントのメールアドレスで、会員の登録が申し込まれたときに送る(FR-143)。
// 管理者のアカウントは、会員のアカウントとは別のメールアドレスで作る(要件定義書の「アカウントと役割」)。
export function memberRegistrationRefusedMail(to: string): Mail {
  return {
    to,
    subject: `【${siteName}】会員の登録のお申し込みについて`,
    text: [
      `このメールアドレスは、${siteName}の管理者のアカウントに使われているため、会員に登録できません。`,
      "会員に登録するときは、別のメールアドレスでお申し込みください。",
      "",
      "管理者のアカウントは、そのまま使えます。",
      "",
      "このメールに心当たりがない場合は、何もせずに削除してください。",
    ].join("\n"),
  };
}

// すでに登録されている知らせ(IF-086)。
export function alreadyRegisteredMail(to: string, loginUrl: string): Mail {
  return {
    to,
    subject: `【${siteName}】会員の登録のお申し込みについて`,
    text: [
      `このメールアドレスは、すでに${siteName}の会員に登録されています。次のページからログインしてください。`,
      "",
      loginUrl,
      "",
      "パスワードを忘れたときは、ログインのページから再設定できます。",
      "",
      "このメールに心当たりがない場合は、何もせずに削除してください。",
    ].join("\n"),
  };
}
