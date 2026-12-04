import type { UnusableInvitationStatus } from "@/modules/producer";

// 招待を受けられないときの表示(SCR-032)。ページを開いたときと、同意を送ったときの、どちらにも使う。
// expired は、新しいリンクを送らせるフォームと一緒に示す(FR-229)。
export function InvitationMessage({
  status,
}: {
  status: UnusableInvitationStatus | "path_changed" | "retry_later";
}) {
  const [title, body] = messages[status];
  return (
    <div role="status" className="mt-6 space-y-3">
      <p className="font-semibold">{title}</p>
      <p>{body}</p>
    </div>
  );
}

const messages = {
  expired: [
    "リンクの期限が過ぎています。",
    "リンクの期限は、リンクが作られてから1時間です。下のボタンを押すと、招待されたメールアドレスに、新しいリンクのメールを送ります。",
  ],
  superseded: [
    "このリンクは使えません。",
    "この招待には、あとから送った新しいリンクがあります。いちばん新しいメールのリンクを開いてください。",
  ],
  used: [
    "この招待は、すでに受けられています。",
    "リンクは一度だけ使えます。生産者として登録したアカウントで、ログインしてください。",
  ],
  cancelled: [
    "この招待は取り消されました。",
    "招待を受けるには、管理者に、もう一度招待を送ってもらってください。",
  ],
  refused: [
    "この招待は受けられません。",
    "このメールアドレスは、管理者のアカウントか、すでに生産者として登録したアカウントに使われています。",
  ],
  not_found: [
    "このリンクは使えません。",
    "届いたメールのリンクを、もう一度開いてください。",
  ],
  path_changed: [
    "このメールアドレスのアカウントの状態が変わりました。",
    "このページを開き直してから、もう一度お試しください。",
  ],
  retry_later: [
    "今は、招待を受けられません。",
    "このメールアドレスの前のアカウントを消しているところです。1時間ほどたってから、このページを開き直して、もう一度お試しください。",
  ],
} as const satisfies Record<
  UnusableInvitationStatus | "path_changed" | "retry_later",
  readonly [string, string]
>;
