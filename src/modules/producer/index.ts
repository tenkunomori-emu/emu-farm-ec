import "server-only";

import { randomUUID } from "node:crypto";

import { requireEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPublicClient } from "@/lib/supabase/public";
import { createUserClient } from "@/lib/supabase/user";
import {
  createInvitedAccount,
  deleteInvitedAccount,
  expiringLinkTokenHash,
  expiringLinkUrl,
  getMemberRecipient,
  getSignedInAccount,
  issueExpiringLink,
  type LoggedInMember,
} from "@/modules/account";
import { createStripeGateway, type ProducerScreen } from "@/modules/stripe";

import * as consent from "./consent";
import * as invitations from "./invitations";
import * as management from "./management";
import * as profile from "./profile";
import * as recipients from "./notification-recipients";
import * as screen from "./screen";
import * as stripeAccount from "./stripe-account";
import * as stripeAccountState from "./stripe-account-state";

// 生産者(基本設計書の SYS-034)。生産者の招待(ENT-006)と、生産者(ENT-005)のデータを持つ。

export type {
  CancelInvitationResult,
  OpenInvitation,
  ResendInvitationResult,
  SendInvitationResult,
} from "./invitations";
export type {
  ConsentInput,
  ConsentResult,
  InvitationLinkCheck,
  ReissueResult,
  UnusableInvitationStatus,
} from "./consent";
export type {
  ChangeFeeRateResult,
  FeeRateChange,
  ProducerDetail,
  ProducerSummary,
} from "./management";
export type {
  LegalNotice,
  LegalNoticeField,
  LegalNoticeInput,
  PageField,
  PageInput,
  PageValue,
  ProducerProfile,
  ProfileInputError,
  SaveProfileResult,
  SellerType,
  ShippingOriginField,
  ShippingOriginInput,
  YamatoCreditContractField,
  YamatoCreditContractInput,
} from "./profile";
export {
  DISPLAY_NAME_MAX_LENGTH,
  INTRODUCTION_MAX_LENGTH,
  REPRESENTATIVE_NAME_MAX_LENGTH,
  SELLER_ADDRESS_LINE_MAX_LENGTH,
  SELLER_BUILDING_MAX_LENGTH,
  SELLER_NAME_MAX_LENGTH,
  validateLegalNotice,
  validatePage,
  validateShippingOrigin,
  validateYamatoCreditContract,
} from "./profile";
export type {
  ProducerInvitationRecipient,
  ProducerStripeNoticeRecipient,
} from "./notification-recipients";
export type {
  ProducerScreenSessionResult,
  ProducerScreenState,
} from "./screen";
export type { StripeAccountResult } from "./stripe-account";
export type { CheckResult, SyncResult } from "./stripe-account-state";
export { PRODUCER_INVITATION_PATH } from "./invitations";

function createInvitationDeps(): invitations.InvitationDeps {
  return {
    db: createAdminClient(),
    createUserClient,
    getSignedInAccount,
    issueExpiringLink,
    newId: randomUUID,
  };
}

// 生産者の招待を、メールアドレスを指定して送る(SCR-047 の入力欄。FR-001、FR-004、FR-219)。
// 入口は、メールアドレスの形を確かめてから呼ぶ。
export function sendProducerInvitation(
  accessToken: string,
  email: string,
): Promise<invitations.SendInvitationResult> {
  return invitations.sendInvitation(createInvitationDeps(), accessToken, email);
}

// 一覧の行から、生産者の招待を送り直す(SCR-047。FR-219)。招待の id で送り直す。
export function resendProducerInvitation(
  accessToken: string,
  invitationId: string,
): Promise<invitations.ResendInvitationResult> {
  return invitations.resendInvitation(
    createInvitationDeps(),
    accessToken,
    invitationId,
  );
}

// まだ受けられていない生産者の招待を取り消す(SCR-047。FR-231)。
export function cancelProducerInvitation(
  accessToken: string,
  invitationId: string,
): Promise<invitations.CancelInvitationResult> {
  return invitations.cancelInvitation(
    createInvitationDeps(),
    accessToken,
    invitationId,
  );
}

// まだ受けられていない生産者の招待の一覧(SCR-047。FR-230)。
export function listOpenProducerInvitations(
  accessToken: string,
): Promise<invitations.OpenInvitation[]> {
  return invitations.listOpenInvitations({ createUserClient }, accessToken);
}

// 生産者の一覧(SCR-047。FR-196)。役割が外れた生産者を含む。
export function listProducers(
  accessToken: string,
): Promise<management.ProducerSummary[]> {
  return management.listProducers({ createUserClient }, accessToken);
}

// 生産者の詳細(SCR-048。FR-196、FR-279)。記録にない生産者には null を返す。
export function getProducerDetail(
  accessToken: string,
  producerId: string,
): Promise<management.ProducerDetail | null> {
  return management.getProducerDetail(
    { createUserClient },
    accessToken,
    producerId,
  );
}

// 生産者のアプリケーション手数料の率を変え、変えた記録を残す(SCR-048。FR-015、FR-279)。
// 率は、画面に入れられた文字のまま渡す。
export function changeProducerFeeRate(
  accessToken: string,
  producerId: string,
  percentInput: string,
): Promise<management.ChangeFeeRateResult> {
  return management.changeFeeRate(
    { db: createAdminClient(), createUserClient, getSignedInAccount },
    accessToken,
    producerId,
    percentInput,
  );
}

function createReadDeps(): recipients.ProducerReadDeps {
  return {
    db: createAdminClient(),
    expiringLinkUrl,
    getMemberRecipient,
    now: () => new Date(),
  };
}

// 生産者の招待のメールの宛先(IF-057、IF-090)。「知らせ」が、送るときに呼ぶ。
export function getProducerInvitationRecipient(linkId: string) {
  return recipients.getProducerInvitationRecipient(createReadDeps(), linkId);
}

// Stripe の求めと、受け付けが止まった知らせ(IF-083)の宛先と中身(IF-057)。「知らせ」が、送るときに呼ぶ。
export function getProducerStripeNoticeRecipient(notificationId: string) {
  return recipients.getProducerStripeNoticeRecipient(
    createReadDeps(),
    notificationId,
  );
}

function createConsentDeps(): consent.ConsentDeps {
  return {
    db: createAdminClient(),
    expiringLinkTokenHash,
    createInvitedAccount,
    deleteInvitedAccount,
    issueExpiringLink,
    newId: randomUUID,
  };
}

// ログインしている会員が、役割が外れていない生産者かを返す。退会の画面(SCR-031)で、退会できないことを先に示すため(TRN-041)と、
// 注文の履歴(SCR-029)で、生産者の画面へのリンクを示すため(FR-148)に使う。その人のログインの状態で読む(AUTH-040)。
// 退会できるかを最後に決めるのは、退会の書き込みのデータベースの関数である。
export async function isActiveProducerMember(
  member: LoggedInMember,
): Promise<boolean> {
  return (
    (await screen.getProducerScreenState({ createUserClient }, member)) !== null
  );
}

// 招待を受ける画面(SCR-032)を開いたときに、リンクの状態を返す。何も変えない(AUTH-017)。
export function checkProducerInvitationLink(
  token: string,
): Promise<consent.InvitationLinkCheck> {
  return consent.checkInvitationLink(createConsentDeps(), token);
}

// 招待に同意する(SCR-032。TRN-034、FR-002、FR-003)。入口は、パスワードの長さを確かめてから呼ぶ(checkPassword)。
export function acceptProducerInvitation(
  token: string,
  input: consent.ConsentInput,
): Promise<consent.ConsentResult> {
  return consent.acceptInvitation(createConsentDeps(), token, input);
}

// 期限の過ぎたリンクのページから、新しいリンクを送らせる(SCR-032。FR-229)。
// 入口は、人のブラウザからの送信かを確かめてから呼ぶ(AUTH-044)。
export function reissueProducerInvitationLink(
  token: string,
): Promise<consent.ReissueResult> {
  return consent.reissueInvitationLink(createConsentDeps(), token);
}

function createStripeAccountDeps(): stripeAccount.StripeAccountDeps {
  return {
    db: createAdminClient(),
    createStripeGateway: () => createStripeGateway(),
    siteUrl: requireEnv("SITE_URL"),
    appEnv: process.env.APP_ENV,
    newId: randomUUID,
  };
}

// 招待に同意した生産者の Stripe のアカウントを作り、ID を記録する(IF-009、TRN-034)。
// 同意の入口が、応答を返したあとに呼ぶ。作れなかったときは、1時間ごとの処理が作り直す。
export function createProducerStripeAccount(
  producerId: string,
): Promise<stripeAccount.StripeAccountResult> {
  return stripeAccount.createPendingStripeAccounts(createStripeAccountDeps(), {
    producerId,
  });
}

// Stripe のアカウントがまだない生産者に、Stripe のアカウントを作り直す(IF-009、OPS-050)。1時間ごとの処理が呼ぶ。
export function createPendingProducerStripeAccounts(): Promise<stripeAccount.StripeAccountResult> {
  return stripeAccount.createPendingStripeAccounts(createStripeAccountDeps());
}

function createStripeAccountStateDeps(): stripeAccountState.StripeAccountStateDeps {
  return {
    db: createAdminClient(),
    createStripeGateway: () => createStripeGateway(),
    newId: randomUUID,
  };
}

// Stripe の知らせ(IF-053)が指すアカウントの生産者を読み直し、状態を合わせる。Stripe の知らせの入口が、署名を確かめたあとに呼ぶ。
// notified のときは、入口が、返した id で知らせを送る。
export function syncProducerStripeAccountByAccountId(
  accountId: string,
): Promise<stripeAccountState.SyncResult> {
  return stripeAccountState.syncStripeAccountStateByAccountId(
    createStripeAccountStateDeps(),
    accountId,
  );
}

// 生産者の Stripe のアカウントの、1日1回の突き合わせ(OPS-041、IF-047)。1日1回の処理の入口が呼び、返した id で知らせを送る。
export function checkProducerStripeAccounts(): Promise<stripeAccountState.CheckResult> {
  return stripeAccountState.checkStripeAccountStates(
    createStripeAccountStateDeps(),
  );
}

// ログインしている会員の、生産者の状態を返す。生産者の役割がない、または外れた会員には null を返す。
// 生産者の画面のページが、表示のたびに呼ぶ(AUTH-030)。その人のログインの状態で読む(AUTH-040)。
export function getProducerScreenState(
  member: LoggedInMember,
): Promise<screen.ProducerScreenState | null> {
  return screen.getProducerScreenState({ createUserClient }, member);
}

// 生産者の画面の、そのページで使う部品を使う許可を作る(IF-020)。部品の許可の入口が、許可を作るたびに呼ぶ。
export function createProducerScreenSession(
  member: LoggedInMember,
  producerScreen: ProducerScreen,
): Promise<screen.ProducerScreenSessionResult> {
  return screen.createProducerScreenSession(
    {
      createUserClient,
      createStripeGateway: () => createStripeGateway(),
    },
    member,
    producerScreen,
  );
}

// 生産者の公開の情報(生産者のページの情報、特定商取引法に基づく表記、発送元の都道府県)を、その人のログインの状態で読む
// (AUTH-040)。生産者の情報の画面(SCR-039)と、管理者の生産者の詳細(SCR-048)が呼ぶ。読めないときは null を返す。
export function getProducerProfile(
  accessToken: string,
  producerId: string,
): Promise<profile.ProducerProfile | null> {
  return profile.getProducerProfile(
    { createUserClient },
    accessToken,
    producerId,
  );
}

// 生産者の公開の情報を、ログインしていない人の立場で読む。生産者のページ(SCR-010)と、特定商取引法に基づく表記の
// ページ(SCR-011)が呼ぶ。管理用の鍵は使わない。役割が外れた生産者と、記録にない生産者には null を返す(FR-163)。
export function getPublicProducerProfile(
  producerId: string,
): Promise<profile.ProducerProfile | null> {
  return profile.getPublicProducerProfile({ createPublicClient }, producerId);
}

// 特定商取引法に基づく表記を保存する(SCR-039。FR-012)。入口は、validateLegalNotice で確かめてから呼ぶ。
export function saveProducerLegalNotice(
  accessToken: string,
  value: profile.LegalNotice,
): Promise<profile.SaveProfileResult> {
  return profile.saveLegalNotice({ createUserClient }, accessToken, value);
}

// 生産者のページの情報を保存する(SCR-039。FR-014)。入口は、validatePage で確かめてから呼ぶ。
export function saveProducerPage(
  accessToken: string,
  value: profile.PageValue,
): Promise<profile.SaveProfileResult> {
  return profile.savePage({ createUserClient }, accessToken, value);
}

// 発送元の都道府県を保存する(SCR-039。FR-028)。入口は、validateShippingOrigin で確かめてから呼ぶ。
export function saveProducerShippingOrigin(
  accessToken: string,
  prefectureCode: number,
): Promise<profile.SaveProfileResult> {
  return profile.saveShippingOrigin(
    { createUserClient },
    accessToken,
    prefectureCode,
  );
}

// 掛売り契約の有無を保存する(SCR-039。FR-286)。入口は、validateYamatoCreditContract で確かめてから呼ぶ。
export function saveProducerYamatoCreditContract(
  accessToken: string,
  hasContract: boolean,
): Promise<profile.SaveProfileResult> {
  return profile.saveYamatoCreditContract(
    { createUserClient },
    accessToken,
    hasContract,
  );
}

// まだ表記を保存していない生産者の、入力欄の最初の値を、生産者が Stripe に登録した情報から作る(SCR-039。FR-282、IF-110)。
// 入力欄に入れるだけで、保存も公開もしない。Stripe のアカウントがないときと、Stripe から読めなかったときは、空の値を返す。
export function getProducerLegalNoticeDefaults(
  stripeAccountId: string | null,
): Promise<profile.LegalNoticeInput> {
  return profile.readLegalNoticeDefaults(
    { createStripeGateway: () => createStripeGateway() },
    stripeAccountId,
  );
}
