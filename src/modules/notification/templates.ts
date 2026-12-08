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

// 2段階認証の手段を登録するためのリンク(IF-088)。手段を1つも登録していない人のパスワードを確かめたときに送る(FR-248)。
// ログインした覚えがなければ、リンクを開かずにパスワードを再設定することを書く(FR-252)。
export function secondFactorEnrollmentMail(
  to: string,
  enrollUrl: string,
): Mail {
  return {
    to,
    subject: `【${siteName}】2段階認証の手段の登録`,
    text: [
      `${siteName}へのログインで、パスワードが確かめられました。`,
      "このアカウントは、ログインに2段階認証が必要です。次のリンクを開き、認証アプリを登録してください。",
      "リンクの期限は、ログインから1時間です。",
      "",
      enrollUrl,
      "",
      "ログインした覚えがない場合は、このリンクを開かずに、ログインのページから、すぐにパスワードを再設定してください。",
      "パスワードが、ほかの人に知られているおそれがあります。",
    ].join("\n"),
  };
}

// 2段階認証の手段の登録の知らせ(IF-089)。手段が登録されたときに、本人に送る(FR-228)。
export function secondFactorRegisteredMail(to: string): Mail {
  return {
    to,
    subject: `【${siteName}】2段階認証の手段が登録されました`,
    text: [
      `${siteName}のアカウントに、2段階認証の手段(認証アプリ)が登録されました。`,
      "",
      "登録した覚えがない場合は、ログインのページから、すぐにパスワードを再設定してください。",
      "パスワードが、ほかの人に知られているおそれがあります。",
      "再設定のあとは、ログインして、2段階認証の手段の画面で、登録した覚えのない手段を消してください。",
      "再設定のあとも2段階認証のコードでログインできないときは、管理者に連絡してください。",
    ].join("\n"),
  };
}

// 2段階認証の手段の削除の知らせ(IF-089)。本人が手段を消したときに、本人に送る(FR-228)。
// 消した覚えがなければ、登録した覚えのない手段が残っているおそれがあるため、パスワードの再設定を求める。
// 残った手段が他人のものだと、本人は再設定のあともコードを出せないため、管理者に手段の登録を消してもらう(FR-234、FR-235)。
export function secondFactorRemovedMail(to: string): Mail {
  return {
    to,
    subject: `【${siteName}】2段階認証の手段が削除されました`,
    text: [
      `${siteName}のアカウントから、2段階認証の手段(認証アプリ)が1つ削除されました。`,
      "",
      "削除した覚えがない場合は、ログインのページから、すぐにパスワードを再設定してください。",
      "パスワードが、ほかの人に知られているおそれがあります。",
      "再設定のあとも2段階認証のコードでログインできないときは、管理者に連絡してください。",
    ].join("\n"),
  };
}

// 2段階認証の手段の削除の知らせ(IF-089)。管理者が、手段の登録をすべて消したときに、本人に送る(FR-228、FR-234、FR-235)。
// 消すと、その人のログインの状態はすべて終わり(FR-245)、次のログインで、手段を登録するためのリンクが届く(FR-236、FR-248)。
// 依頼した覚えがなければ、パスワードを知っている他人が、本人より先に手段を登録しようとしているおそれがあるため、
// パスワードの再設定と、管理者への連絡を求める。
export function secondFactorAllRemovedMail(to: string): Mail {
  return {
    to,
    subject: `【${siteName}】2段階認証の手段がすべて削除されました`,
    text: [
      `${siteName}の管理者が、このアカウントの2段階認証の手段(認証アプリ)の登録を、すべて削除しました。`,
      "このアカウントのログインは、すべて終了しました。",
      "",
      "次にログインすると、このメールアドレスに、2段階認証の手段を登録するためのリンクが届きます。",
      "リンクを開き、認証アプリを登録し直してください。",
      "",
      "削除を依頼した覚えがない場合は、ログインのページから、すぐにパスワードを再設定し、管理者に連絡してください。",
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

// 生産者の招待(IF-090)。管理者が招待を送ったとき(FR-001)と、送り直したとき(FR-219)に送る。
// リンクの期限が過ぎても、開いたページから、新しいリンクを送らせられる(FR-229、FR-230)。
// 期限の起点は、リンクを作ったときである。送り直し(IF-105)でメールが遅れて届くことがあるため、メールを送ったときとは書かない。
// 本人が新しいリンクを送らせたとき(FR-229)にも同じ文面を使うため、だれが送ったかも書かない。
export function producerInvitationMail(to: string, inviteUrl: string): Mail {
  return {
    to,
    subject: `【${siteName}】生産者としての登録のご案内`,
    text: [
      `${siteName}の管理者から、生産者としての登録のご案内が届きました。`,
      "",
      "次のリンクを開き、表示されたページで、生産者向けの利用規約に同意すると、生産者として登録されます。",
      "リンクの期限は、リンクが作られてから1時間です。リンクは一度だけ使えます。",
      "",
      inviteUrl,
      "",
      "期限を過ぎたときは、リンクを開いたページから、新しいリンクを送れます。",
      "このメールに心当たりがない場合は、何もせずに削除してください。同意しなければ、登録されません。",
    ].join("\n"),
  };
}

// Stripe の求めと、受け付けが止まった知らせ(IF-083)。Stripe が生産者に情報を求めたときと、支払いの受け付けか入金を止めたときに
// 送る(FR-260)。中身は、知らせを記録したときの状態で、送り直しでも変わらない(IF-105)。
// 生産者は Stripe のダッシュボードを使わず、情報はサイトの中で出す(FR-007、FR-010)。
export type ProducerStripeNotice = {
  paymentsEnabled: boolean;
  requirementsDue: boolean;
  // 情報を出す期限(ISO 8601)。ないときは null で、期限は書かない。
  deadline: string | null;
  payoutsEnabled: boolean;
};

const deadlineFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "long",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function producerStripeRequirementsMail(
  to: string,
  notice: ProducerStripeNotice,
  producerUrl: string,
): Mail {
  const lines: string[] = [];
  if (notice.requirementsDue) {
    lines.push(
      `${siteName}の決済を扱う Stripe が、売上の受け取りに必要な情報の提出を求めています。`,
    );
    if (notice.deadline) {
      lines.push(
        `提出の期限は、${deadlineFormat.format(new Date(notice.deadline))}(日本時間)です。`,
      );
    }
  }
  if (!notice.paymentsEnabled) {
    lines.push(
      "Stripe が支払いの受け付けを有効にしていないため、今は、あなたの商品を注文できません。",
    );
  }
  if (!notice.payoutsEnabled) {
    lines.push("Stripe が、売上の入金を有効にしていません。");
  }
  return {
    to,
    subject: notice.requirementsDue
      ? `【${siteName}】Stripe が情報の提出を求めています`
      : `【${siteName}】Stripe の支払いの受け付けか入金が止まっています`,
    text: [
      ...lines,
      "",
      "次のページを開き、求められている情報を確かめて提出してください。ログインしていないときは、ログインを求められます。",
      "",
      producerUrl,
      "",
      "提出した情報を Stripe が確かめ終えると、支払いの受け付けと入金が有効になります。",
    ].join("\n"),
  };
}
