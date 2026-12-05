import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";
import type { InvitedAccountResult, IssuedLink } from "@/modules/account";

// 招待への同意と、生産者の役割(SCR-032。TRN-034、FR-002、FR-003、FR-212、FR-217、FR-218、FR-229、FR-233、FR-243、
// FR-253、FR-255、FR-256)。作りの決定は、Issue #269 の「補足」にある。
// 招待の状態を確かめ、生産者の役割を付け、新しいリンクを出すのは、データベースの関数である(1つの書き込み。SYS-022)。
// リンクの値から記録の値を求めること、Supabase の認証のアカウントを作り、消すことは、「会員とログイン」が行う(SYS-049、AUTH-020)。

type Db = SupabaseClient<Database>;

export type ConsentDeps = {
  db: Db;
  expiringLinkTokenHash: (token: string) => string | null;
  createInvitedAccount: (
    email: string,
    password: string,
  ) => Promise<InvitedAccountResult>;
  deleteInvitedAccount: (authUserId: string) => Promise<void>;
  issueExpiringLink: () => IssuedLink;
  newId: () => string;
};

// リンクを使えないときの状態。
// expired: このリンクは使えず(期限を過ぎた、送り直しで使えなくした)、その招待に使えるリンクもない。新しいリンクを送らせられる(FR-229)。
// superseded: このリンクは使えないが、その招待に、期限の前の使えるリンクがある。最新のメールのリンクを開いてもらう。
// used: 招待は受けられた(FR-217)。cancelled: 招待は取り消された(FR-233)。
// refused: 受けられない招待(管理者のメールアドレスになった(FR-243)、すでに生産者の会員のメールアドレス(ENT-005))。
// not_found: リンクがない。
export type UnusableInvitationStatus =
  "expired" | "superseded" | "used" | "cancelled" | "refused" | "not_found";

const unusableStatuses: readonly UnusableInvitationStatus[] = [
  "expired",
  "superseded",
  "used",
  "cancelled",
  "refused",
  "not_found",
];

// 招待を受ける画面を開いたときの、リンクの状態。
// usable: 同意できる。hasMember は、そのメールアドレスの退会していない会員がいるか(パスワードを決める欄を出すかに使う)。
export type InvitationLinkCheck =
  | { status: "usable"; email: string; hasMember: boolean }
  | { status: UnusableInvitationStatus };

// 招待を受ける画面(SCR-032)を開いたときに、リンクの状態を返す。何も変えない(AUTH-017)。
export async function checkInvitationLink(
  deps: Pick<ConsentDeps, "db" | "expiringLinkTokenHash">,
  token: string,
): Promise<InvitationLinkCheck> {
  const tokenHash = deps.expiringLinkTokenHash(token);
  if (!tokenHash) {
    return { status: "not_found" };
  }
  const { data, error } = await deps.db.rpc("producer_check_invitation_link", {
    p_token_hash: tokenHash,
  });
  if (error) {
    throw error;
  }
  if (data.status === "usable") {
    if (data.email === null || data.has_member === null) {
      throw new Error(
        "使えるリンクの確かめの結果に、メールアドレスがありません",
      );
    }
    return { status: "usable", email: data.email, hasMember: data.has_member };
  }
  return { status: unusableStatus(data.status, "リンクの確かめ") };
}

// 同意の入力。
// agreedToProducerTerms: 生産者向けの利用規約に同意した(FR-002)。
// newMember: 会員のアカウントがない人の同意のときだけある。パスワード(FR-255)と、購入者向けの利用規約とプライバシーポリシーへの
// 同意(FR-212)。入口は、パスワードの長さを確かめてから渡す(checkPassword)。
export type ConsentInput = {
  agreedToProducerTerms: boolean;
  newMember?: { password: string; agreedToBuyerTerms: boolean };
};

// 同意した結果。
// accepted: 生産者の役割を付け、その会員のログインの状態をすべて終わらせた(FR-253)。次のログインで、2段階認証を求める。
//   producerId は、役割を付けた生産者の id である。入口が、Stripe のアカウントを作るときに使う(IF-009)。
//   読めなかったときは null にする(役割は付いている。アカウントは、1時間ごとの処理が作る)。
// terms_not_agreed: 規約に同意していない(FR-002、FR-212)。何も変えない。
// path_changed: 画面を開いたあとに、会員のアカウントの有無が変わった。画面を開き直してもらう。
// retry_later: 退会したアカウントがまだ消えていないなど、今はアカウントを作れない。時間をおいて、もう一度押してもらう。
export type ConsentResult =
  | { status: "accepted"; producerId: string | null }
  | {
      status:
        | UnusableInvitationStatus
        | "terms_not_agreed"
        | "path_changed"
        | "retry_later";
    };

// 招待に同意する。どちらの道(会員のアカウントがある人か、ない人か)かは、画面を開いたときではなく、書き込むときの状態で
// データベースの関数が決め直す。会員のアカウントがない人の同意では、アカウントを作ってから関数を呼び、関数が受け付けなかったときは、
// 作ったアカウントをその場で消す(FR-233 の「アカウントも作られない」)。
export async function acceptInvitation(
  deps: Omit<ConsentDeps, "issueExpiringLink" | "newId">,
  token: string,
  input: ConsentInput,
): Promise<ConsentResult> {
  if (
    !input.agreedToProducerTerms ||
    (input.newMember && !input.newMember.agreedToBuyerTerms)
  ) {
    return { status: "terms_not_agreed" };
  }
  const tokenHash = deps.expiringLinkTokenHash(token);
  if (!tokenHash) {
    return { status: "not_found" };
  }

  if (!input.newMember) {
    return await accept(deps, tokenHash, undefined);
  }

  const link = await checkInvitationLink(deps, token);
  if (link.status !== "usable") {
    return link;
  }
  if (link.hasMember) {
    return { status: "path_changed" };
  }
  const created = await deps.createInvitedAccount(
    link.email,
    input.newMember.password,
  );
  switch (created.status) {
    case "created":
      break;
    case "member":
      return { status: "path_changed" };
    case "admin":
      return { status: "refused" };
    case "retry_later":
      return { status: "retry_later" };
  }

  let result: ConsentResult;
  try {
    result = await accept(deps, tokenHash, created.authUserId);
  } catch (error) {
    await deps.deleteInvitedAccount(created.authUserId);
    throw error;
  }
  if (result.status !== "accepted") {
    await deps.deleteInvitedAccount(created.authUserId);
  }
  return result;
}

async function accept(
  deps: Pick<ConsentDeps, "db">,
  tokenHash: string,
  authUserId: string | undefined,
): Promise<ConsentResult> {
  const { data, error } = await deps.db.rpc("producer_accept_invitation", {
    p_token_hash: tokenHash,
    p_auth_user_id: authUserId,
  });
  if (error) {
    throw error;
  }
  switch (data) {
    case "accepted":
      return {
        status: "accepted",
        producerId: await producerIdOfInvitationToken(deps.db, tokenHash),
      };
    case "path_changed":
      return { status: data };
    // 渡したアカウントが、同じ時の会員の登録の申し込みに消されたか、会員になった。画面を開き直してもらう。
    case "invalid_account":
      return { status: "path_changed" };
    default:
      return { status: unusableStatus(data, "同意") };
  }
}

// 招待のリンクの値から、その招待で役割を付けた生産者の id を返す。ないとき、読めなかったときは null を返す。
// 役割は、もう付いている。読めなくても同意の結果は変えず、Stripe のアカウントは1時間ごとの処理に任せる。
export async function producerIdOfInvitationToken(
  db: Db,
  tokenHash: string,
): Promise<string | null> {
  const { data, error } = await db.rpc("producer_find_by_invitation_token", {
    p_token_hash: tokenHash,
  });
  if (error) {
    console.error("同意した生産者の id を読めなかった", error);
    return null;
  }
  return data ?? null;
}

// 新しいリンクを送らせた結果。
// sent: 新しいリンクの知らせを記録した。notificationId で、すぐに送る。
// usable: 開いたリンクが、まだ使える。送らない。
export type ReissueResult =
  | { status: "sent"; notificationId: string }
  | { status: Exclude<UnusableInvitationStatus, "expired"> | "usable" };

// 期限の過ぎたリンクのページから、招待されたメールアドレスに新しいリンクを送らせる(FR-229)。
// メールアドレスは入れさせず、開いたリンクの記録から招待を読む(AUTH-018)。送れるかは、招待の状態で、データベースの関数が決める。
// 入口は、人のブラウザからの送信かを確かめてから呼ぶ(AUTH-044)。
export async function reissueInvitationLink(
  deps: Pick<
    ConsentDeps,
    "db" | "expiringLinkTokenHash" | "issueExpiringLink" | "newId"
  >,
  token: string,
): Promise<ReissueResult> {
  const tokenHash = deps.expiringLinkTokenHash(token);
  if (!tokenHash) {
    return { status: "not_found" };
  }
  const link = deps.issueExpiringLink();
  const notificationId = deps.newId();
  const { data, error } = await deps.db.rpc(
    "producer_reissue_invitation_link",
    {
      p_token_hash: tokenHash,
      p_link_id: link.linkId,
      p_new_token_hash: link.tokenHash,
      p_expires_at: link.expiresAt,
      p_notification_id: notificationId,
    },
  );
  if (error) {
    throw error;
  }
  switch (data) {
    case "sent":
      return { status: "sent", notificationId };
    case "usable":
      return { status: "usable" };
    default: {
      const status = unusableStatus(data, "新しいリンクを送らせた");
      if (status === "expired") {
        throw new Error(
          "新しいリンクを送らせた結果が、expired のまま返りました",
        );
      }
      return { status };
    }
  }
}

function unusableStatus(
  value: string | null,
  label: string,
): UnusableInvitationStatus {
  const status = unusableStatuses.find((s) => s === value);
  if (!status) {
    throw new Error(`${label}の結果が分かりません: ${value}`);
  }
  return status;
}
