import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";
import type { SignedInAccount } from "@/modules/account";

import { parseFeePercent } from "./fee-percent";

// 管理者の画面の、生産者の一覧(SCR-047)と生産者の詳細(SCR-048)。FR-015、FR-196、FR-279。
// 作りの決定は、Issue #320 にある。
// 読み取りは、Next.js のアプリが、その人のログインの状態でデータベースを呼ぶ(AUTH-040)。データベースの関数が、
// ログインを終えた管理者かを確かめ、そうでないときは行を返さない。
// 率を変えるときは、Next.js のアプリが、その人のログインの状態で生産者の詳細を読み、オーナーかと、生産者の状態を確かめてから
// (AUTH-030、AUTH-039)、管理用の鍵で書き込みの関数を呼ぶ。書き込みの関数も、この画面のログインの状態がオーナーかを、
// もう一度確かめる(SYS-018)。片方の確かめに誤りがあっても、オーナーでない人に率を変えさせないためである(NFR-011)。

type Db = SupabaseClient<Database>;

export type ManagementDeps = {
  db: Db;
  createUserClient: (accessToken: string) => Db;
  getSignedInAccount: (accessToken: string) => Promise<SignedInAccount | null>;
};

// 生産者の一覧の1行。email は、会員のアカウントが消えているとき(退会した会員)は null である。
export type ProducerSummary = {
  id: string;
  email: string | null;
  roleGrantedAt: string;
  removedAt: string | null;
};

// 生産者の一覧(SCR-047。FR-196)。役割が外れた生産者を含め、役割が付いた順(新しい順)に返す。
// ログインを終えた管理者でないときは、空の一覧になる。
export async function listProducers(
  deps: Pick<ManagementDeps, "createUserClient">,
  accessToken: string,
): Promise<ProducerSummary[]> {
  const { data, error } = await deps
    .createUserClient(accessToken)
    .rpc("producer_list_producers");
  if (error) {
    throw error;
  }
  return data.map((row) => ({
    id: row.producer_id,
    email: nullable(row.email),
    roleGrantedAt: row.role_granted_at,
    removedAt: nullable(row.removed_at),
  }));
}

// 生産者の詳細(SCR-048)に示す、登録の情報(FR-196)と、率を変えた記録(FR-279)。
// viewerIsOwner は、率を変える欄を示すかに使う。率を変えるときは、データベースの関数が、もう一度確かめる。
export type ProducerDetail = {
  id: string;
  email: string | null;
  termsAgreedAt: string;
  roleGrantedAt: string;
  removedAt: string | null;
  applicationFeePercent: number;
  stripe: {
    accountId: string | null;
    paymentsEnabled: boolean;
    requirementsDue: boolean;
    requirementsDeadline: string | null;
    payoutsEnabled: boolean;
    checkedAt: string | null;
  };
  viewerIsOwner: boolean;
  feeRateChanges: FeeRateChange[];
};

// 率を変えた記録(ENT-033)の1件。changedByEmail は、操作した管理者のアカウントが消えているときは null である。
export type FeeRateChange = {
  changedAt: string;
  previousPercent: number;
  newPercent: number;
  changedByEmail: string | null;
};

// 生産者の詳細を返す。記録にない生産者と、ログインを終えた管理者でないときは、null を返す。
export async function getProducerDetail(
  deps: Pick<ManagementDeps, "createUserClient">,
  accessToken: string,
  producerId: string,
): Promise<ProducerDetail | null> {
  // 生産者の id は、ページの URL から受け取る。形の違う値は、データベースが誤りを返すため、先に除く。
  if (!UUID_PATTERN.test(producerId)) {
    return null;
  }
  const client = deps.createUserClient(accessToken);
  const { data, error } = await client
    .rpc("producer_get_detail", { p_producer_id: producerId })
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    return null;
  }
  const changes = await client.rpc("producer_list_fee_rate_changes", {
    p_producer_id: producerId,
  });
  if (changes.error) {
    throw changes.error;
  }
  return {
    id: data.producer_id,
    email: nullable(data.email),
    termsAgreedAt: data.terms_agreed_at,
    roleGrantedAt: data.role_granted_at,
    removedAt: nullable(data.removed_at),
    applicationFeePercent: data.application_fee_percent,
    stripe: {
      accountId: nullable(data.stripe_account_id),
      paymentsEnabled: data.stripe_payments_enabled,
      requirementsDue: data.stripe_requirements_due,
      requirementsDeadline: nullable(data.stripe_requirements_deadline),
      payoutsEnabled: data.stripe_payouts_enabled,
      checkedAt: nullable(data.stripe_checked_at),
    },
    viewerIsOwner: data.viewer_is_owner,
    feeRateChanges: changes.data.map((row) => ({
      changedAt: row.changed_at,
      previousPercent: row.previous_percent,
      newPercent: row.new_percent,
      changedByEmail: nullable(row.changed_by_email),
    })),
  };
}

// 率を変えた結果。
// changed: 変えた。unchanged: 今の率と同じため、何も変えなかった。
// invalid_percent: 0以上100未満、小数2桁までの値でない。
// not_found: 記録にない生産者。removed: 役割が外れた生産者のため、変えなかった。
// not_owner: この画面が、ログインを終えたオーナーでない(スタッフ、引き継いだ前のオーナー、ほかの画面で終わったログインの状態)。
// not_signed_in: この画面は、ログインを終えた管理者のログインの状態ではない。
export type ChangeFeeRateResult = {
  status:
    | "changed"
    | "unchanged"
    | "invalid_percent"
    | "not_found"
    | "removed"
    | "not_owner"
    | "not_signed_in";
};

// 生産者のアプリケーション手数料の率を変え、変えた記録を残す(SCR-048。FR-015、FR-279)。
// 率は、画面に入れられた文字のまま受け取り、ここで数に直す。
export async function changeFeeRate(
  deps: ManagementDeps,
  accessToken: string,
  producerId: string,
  percentInput: string,
): Promise<ChangeFeeRateResult> {
  const account = await deps.getSignedInAccount(accessToken);
  if (account?.accountKind !== "admin") {
    return { status: "not_signed_in" };
  }
  const percent = parseFeePercent(percentInput);
  if (percent === null) {
    return { status: "invalid_percent" };
  }
  if (!UUID_PATTERN.test(producerId)) {
    return { status: "not_found" };
  }

  // その人のログインの状態で、オーナーかと、生産者の状態を確かめる。
  const detail = await deps
    .createUserClient(accessToken)
    .rpc("producer_get_detail", { p_producer_id: producerId })
    .maybeSingle();
  if (detail.error) {
    throw detail.error;
  }
  if (!detail.data) {
    return { status: "not_found" };
  }
  if (!detail.data.viewer_is_owner) {
    return { status: "not_owner" };
  }
  if (detail.data.removed_at) {
    return { status: "removed" };
  }

  const { data, error } = await deps.db.rpc("producer_change_fee_rate", {
    p_session_id: account.sessionId,
    p_auth_user_id: account.authUserId,
    p_producer_id: producerId,
    p_percent: percent,
  });
  if (error) {
    throw error;
  }
  switch (data) {
    case "changed":
    case "unchanged":
    case "invalid_percent":
    case "not_found":
    case "removed":
      return { status: data };
    case "rejected":
      return { status: "not_owner" };
    default:
      throw new Error(`率を変えた結果が分かりません: ${data}`);
  }
}

// データベースの関数が返す表の列は、型では空でないものとして作られる。空のことがある列を、null として扱う。
function nullable<T>(value: T | null | undefined): T | null {
  return value ?? null;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
