import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";
import type { IssuedLink, SignedInAccount } from "@/modules/account";

// 生産者の招待(SCR-047。FR-001、FR-004、FR-219、FR-230、FR-231、FR-243。基本設計書の SYS-034、SYS-049、AUTH-036)。
// 作りの決定は、Issue #267 の「補足」にある。
// 招待(ENT-006)は「生産者」が持つ。リンクは「会員とログイン」が出し(SYS-049)、招待とリンクと知らせの記録は、
// データベースの関数(入力欄からは producer_send_invitation、一覧の行からは producer_resend_invitation)が、
// それぞれ1つの書き込みで作る(SYS-022、IF-105)。
// 管理者かどうかは、データベースの関数が、この画面のログインの状態で確かめる(SYS-018)。

type Db = SupabaseClient<Database>;

// 招待を受ける画面(SCR-032)。招待のメールのリンクが指す。
export const PRODUCER_INVITATION_PATH = "/producer-invitation";

export type InvitationDeps = {
  db: Db;
  createUserClient: (accessToken: string) => Db;
  getSignedInAccount: (accessToken: string) => Promise<SignedInAccount | null>;
  issueExpiringLink: () => IssuedLink;
  newId: () => string;
};

// 送った結果。
// sent: 招待の知らせを記録した。notificationId で、すぐに送る。
// admin_email: 管理者のアカウントのメールアドレスのため、送らない(FR-004)。
// already_producer: 生産者の会員のメールアドレスのため、送らない(生産者は会員1人につき1件まで。ENT-005)。
// not_signed_in: この画面は、ログインを終えた管理者のログインの状態ではない。
export type SendInvitationResult =
  | { status: "sent"; notificationId: string }
  | { status: "admin_email" | "already_producer" | "not_signed_in" };

// 招待を送る。メールアドレスは、入口が形を確かめ、小文字にそろえてから渡す(normalizeEmail、isValidEmail)。
// まだ受けられていない招待があれば、その招待に新しいリンクを出し、前のリンクを使えなくする(FR-219、FR-249)。
export async function sendInvitation(
  deps: InvitationDeps,
  accessToken: string,
  email: string,
): Promise<SendInvitationResult> {
  const account = await deps.getSignedInAccount(accessToken);
  if (account?.accountKind !== "admin") {
    return { status: "not_signed_in" };
  }

  const link = deps.issueExpiringLink();
  const notificationId = deps.newId();
  const { data, error } = await deps.db.rpc("producer_send_invitation", {
    p_session_id: account.sessionId,
    p_auth_user_id: account.authUserId,
    p_email: email,
    p_link_id: link.linkId,
    p_token_hash: link.tokenHash,
    p_expires_at: link.expiresAt,
    p_notification_id: notificationId,
  });
  if (error) {
    throw error;
  }
  switch (data) {
    case "sent":
      return { status: "sent", notificationId };
    case "admin_email":
    case "already_producer":
      return { status: data };
    case "rejected":
      return { status: "not_signed_in" };
    default:
      throw new Error(`招待を送った結果が分かりません: ${data}`);
  }
}

// 送り直した結果。
// sent: 新しいリンクの知らせを記録した。not_open: 受けられた、取り消された、ない(ほかの画面で取り消された、などを含む)。
// admin_email: 招待のあとに、そのメールアドレスで管理者のアカウントが作られたため、送らない(FR-243)。
// already_producer: 招待のあとに、そのメールアドレスの会員が生産者になったため、送らない(ENT-005)。
// not_signed_in: この画面は、ログインを終えた管理者のログインの状態ではない。
export type ResendInvitationResult =
  | { status: "sent"; notificationId: string }
  | {
      status: "not_open" | "admin_email" | "already_producer" | "not_signed_in";
    };

// 一覧の行から、その招待を送り直す(FR-219)。招待の id で送り直し、まだ受けられていない招待のときだけ、新しいリンクを出す。
// メールアドレスで送り直すと、一覧を開いたあとにほかの画面で取り消された招待が、新しい招待として作り直されるためである(FR-231)。
export async function resendInvitation(
  deps: InvitationDeps,
  accessToken: string,
  invitationId: string,
): Promise<ResendInvitationResult> {
  const account = await deps.getSignedInAccount(accessToken);
  if (account?.accountKind !== "admin") {
    return { status: "not_signed_in" };
  }
  // 招待の id は、画面の送信から受け取る。形の違う値は、データベースが誤りを返すため、先に除く。
  if (!UUID_PATTERN.test(invitationId)) {
    return { status: "not_open" };
  }

  const link = deps.issueExpiringLink();
  const notificationId = deps.newId();
  const { data, error } = await deps.db.rpc("producer_resend_invitation", {
    p_session_id: account.sessionId,
    p_auth_user_id: account.authUserId,
    p_invitation_id: invitationId,
    p_link_id: link.linkId,
    p_token_hash: link.tokenHash,
    p_expires_at: link.expiresAt,
    p_notification_id: notificationId,
  });
  if (error) {
    throw error;
  }
  switch (data) {
    case "sent":
      return { status: "sent", notificationId };
    case "not_open":
    case "admin_email":
    case "already_producer":
      return { status: data };
    case "rejected":
      return { status: "not_signed_in" };
    default:
      throw new Error(`招待を送り直した結果が分かりません: ${data}`);
  }
}

// 取り消した結果。
// cancelled: 取り消した。not_open: 受けられた、取り消された、ない(ほかの画面で取り消された、などを含む)。
// not_signed_in: この画面は、ログインを終えた管理者のログインの状態ではない。
export type CancelInvitationResult = {
  status: "cancelled" | "not_open" | "not_signed_in";
};

// まだ受けられていない招待を取り消す(FR-231)。招待されたメールアドレスを消し、その招待のリンクを使えなくする。
export async function cancelInvitation(
  deps: Pick<InvitationDeps, "db" | "getSignedInAccount">,
  accessToken: string,
  invitationId: string,
): Promise<CancelInvitationResult> {
  const account = await deps.getSignedInAccount(accessToken);
  if (account?.accountKind !== "admin") {
    return { status: "not_signed_in" };
  }
  // 招待の id は、画面の送信から受け取る。形の違う値は、データベースが誤りを返すため、先に除く。
  if (!UUID_PATTERN.test(invitationId)) {
    return { status: "not_open" };
  }

  const { data, error } = await deps.db.rpc("producer_cancel_invitation", {
    p_session_id: account.sessionId,
    p_auth_user_id: account.authUserId,
    p_invitation_id: invitationId,
  });
  if (error) {
    throw error;
  }
  switch (data) {
    case "cancelled":
    case "not_open":
      return { status: data };
    case "rejected":
      return { status: "not_signed_in" };
    default:
      throw new Error(`招待を取り消した結果が分かりません: ${data}`);
  }
}

export type OpenInvitation = {
  id: string;
  email: string;
  invitedAt: string;
  lastSentAt: string;
};

// まだ受けられていない招待を、最後に送った順(新しい順)に返す(SCR-047。FR-230)。
// ログインを終えた管理者でないときは、空を返す(データベースの関数が、この画面のログインの状態で確かめる)。
export async function listOpenInvitations(
  deps: Pick<InvitationDeps, "createUserClient">,
  accessToken: string,
): Promise<OpenInvitation[]> {
  const { data, error } = await deps
    .createUserClient(accessToken)
    .rpc("producer_list_open_invitations");
  if (error) {
    throw error;
  }
  return data.map((row) => ({
    id: row.invitation_id,
    email: row.email,
    invitedAt: row.invited_at,
    lastSentAt: row.last_sent_at,
  }));
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
