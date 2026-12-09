import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import {
  listProducerSecondFactorRemovals,
  type SecondFactorRemovalRecord,
} from "@/modules/account";
import { PREFECTURES } from "@/lib/japanese-address";
import {
  getProducerDetail,
  getProducerProfile,
  type ProducerDetail,
  type ProducerProfile,
} from "@/modules/producer";

import { adminAccessToken } from "../../access-token";
import {
  FEE_RATE_MESSAGES,
  PRODUCER_DETAIL_RESULTS,
  PRODUCERS_PATH,
  SECOND_FACTOR_REMOVAL_MESSAGES,
  secondFactorRemovalPath,
} from "../state";
import { FeeRateForm } from "./fee-rate-form";

export const metadata: Metadata = {
  title: "生産者の詳細",
  robots: { index: false, follow: false },
};

// 生産者の詳細(SCR-048)。登録の情報を示し(FR-196)、オーナーがアプリケーション手数料の率を変え(FR-015)、
// 変えた記録を示す(FR-279、SCR-007)。管理者が、2段階認証の手段の登録をすべて消す確かめのページへ進め(FR-234)、
// 消した記録を示す(FR-254、SCR-007)。2段階目を終えた管理者だけが開ける(AUTH-008、AUTH-013)。
// 役割が外れた生産者も開ける(FR-196)。生産者の公開の情報(特定商取引法に基づく表記、生産者のページの情報、発送元の都道府県)も
// 示す(Issue #326)。役割が外れた生産者の表記は、役割が外れた時点のものである(TRN-041)。
export default function ProducerDetailPage({
  params,
  searchParams,
}: PageProps<"/admin/producers/[producerId]">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">生産者の詳細</h1>
      <p className="mt-4">
        <Link href={PRODUCERS_PATH} className="text-blue-700 underline">
          生産者の一覧に戻る
        </Link>
      </p>
      {/* ログインの状態は、求めのたびに確かめるため、Suspense の中で読む(Next.js の Cache Components) */}
      <Suspense>
        <Detail params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Detail({
  params,
  searchParams,
}: Pick<
  PageProps<"/admin/producers/[producerId]">,
  "params" | "searchParams"
>) {
  const accessToken = await adminAccessToken();
  const { producerId } = await params;
  const producer = await getProducerDetail(accessToken, producerId);
  // 記録にない生産者は、このページの中に、見つからないと示す(送り先の住所の更新のページと同じ形)。
  // ログインの状態は Suspense の中で確かめるため、notFound() を呼んでも、応答はすでに始まっていて 404 にはならない
  // (Next.js の公式ドキュメント「notFound」の「Calling notFound() after streaming has started」)。
  if (!producer) {
    return (
      <p role="alert" className="mt-6">
        {FEE_RATE_MESSAGES.not_found}
      </p>
    );
  }
  const [removals, profile] = await Promise.all([
    listProducerSecondFactorRemovals(accessToken, producer.id),
    getProducerProfile(accessToken, producer.id),
  ]);
  const { result } = await searchParams;
  const message =
    typeof result === "string" && Object.hasOwn(PRODUCER_DETAIL_RESULTS, result)
      ? PRODUCER_DETAIL_RESULTS[result as keyof typeof PRODUCER_DETAIL_RESULTS]
      : null;

  return (
    <>
      {message && (
        <p
          role="status"
          className="mt-6 rounded border border-gray-300 bg-gray-50 p-3"
        >
          {message}
        </p>
      )}
      <RegistrationSection producer={producer} />
      <PublicProfileSection profile={profile} />
      <FeeRateSection producer={producer} />
      <SecondFactorSection producer={producer} removals={removals} />
    </>
  );
}

const dateTimeFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  dateStyle: "medium",
  timeStyle: "short",
});

const percentFormat = new Intl.NumberFormat("ja-JP", {
  maximumFractionDigits: 2,
});

function formatDateTime(value: string): string {
  return dateTimeFormat.format(new Date(value));
}

function formatPercent(value: number): string {
  return `${percentFormat.format(value)}%`;
}

// 登録の情報(FR-196)。Stripe のアカウントの状態は、サイトが最後に Stripe から読み直したもの(ENT-005)である。
function RegistrationSection({ producer }: { producer: ProducerDetail }) {
  const { stripe } = producer;
  const rows: [string, string][] = [
    ["メールアドレス", producer.email ?? "なし(退会した会員)"],
    [
      "生産者向けの利用規約に同意した日時",
      formatDateTime(producer.termsAgreedAt),
    ],
    ["役割が付いた日時", formatDateTime(producer.roleGrantedAt)],
    [
      "役割が外れた日時",
      producer.removedAt ? formatDateTime(producer.removedAt) : "外れていない",
    ],
    ["Stripe のアカウントの ID", stripe.accountId ?? "まだない"],
    ["支払いの受け付け", stripe.paymentsEnabled ? "有効" : "無効"],
    [
      "Stripe が求めている情報",
      stripe.requirementsDue
        ? stripe.requirementsDeadline
          ? `あり(期限: ${formatDateTime(stripe.requirementsDeadline)})`
          : "あり"
        : "なし",
    ],
    ["入金", stripe.payoutsEnabled ? "有効" : "無効"],
    [
      "Stripe から最後に読み直した日時",
      stripe.checkedAt ? formatDateTime(stripe.checkedAt) : "まだない",
    ],
  ];

  return (
    <section aria-labelledby="registration-heading" className="mt-8">
      <h2 id="registration-heading" className="text-xl font-semibold">
        登録の情報
      </h2>
      <dl className="mt-4 space-y-3">
        {rows.map(([term, value]) => (
          <div key={term}>
            <dt className="text-sm text-gray-600">{term}</dt>
            <dd className="break-all">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// 生産者の公開の情報(FR-012、FR-014、FR-028)。管理者は、役割が外れた生産者のものも読める(FR-196)。
// 公開の情報の行は、生産者の役割が付くときに作るため、行がない(null)ことは起きない。起きたときは、まだないと示す。
function PublicProfileSection({
  profile,
}: {
  profile: ProducerProfile | null;
}) {
  const notice = profile?.legalNotice ?? null;
  const notEntered = "まだ入れていない";
  const rows: [string, string][] = [
    [
      "個人か法人か",
      notice
        ? notice.sellerType === "corporation"
          ? "法人"
          : "個人"
        : notEntered,
    ],
    ["氏名(名称)", notice?.sellerName ?? notEntered],
    ...(notice?.sellerType === "corporation"
      ? ([
          [
            "代表者または通信販売の業務の責任者の氏名",
            notice.representativeName ?? notEntered,
          ],
        ] as [string, string][])
      : []),
    [
      "住所",
      notice
        ? `〒${notice.postalCode.slice(0, 3)}-${notice.postalCode.slice(3)} ${PREFECTURES[notice.prefectureCode - 1]}${notice.addressLine}${notice.building ? ` ${notice.building}` : ""}`
        : notEntered,
    ],
    ["電話番号", notice?.phone ?? notEntered],
    ["表示名", profile?.displayName ?? notEntered],
    ["紹介文", profile?.introduction ?? notEntered],
    [
      "発送元の都道府県",
      profile?.shippingPrefectureCode
        ? PREFECTURES[profile.shippingPrefectureCode - 1]
        : notEntered,
    ],
  ];

  return (
    <section aria-labelledby="public-profile-heading" className="mt-10">
      <h2 id="public-profile-heading" className="text-xl font-semibold">
        公開の情報
      </h2>
      <dl className="mt-4 space-y-3">
        {rows.map(([term, value]) => (
          <div key={term}>
            <dt className="text-sm text-gray-600">{term}</dt>
            <dd className="break-all whitespace-pre-wrap">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// アプリケーション手数料の率(FR-015)と、率を変えた記録(FR-279、SCR-007)。
// 率を変える欄は、オーナーにだけ、役割が外れていない生産者で示す。
function FeeRateSection({ producer }: { producer: ProducerDetail }) {
  const canChange = producer.viewerIsOwner && producer.removedAt === null;
  return (
    <section aria-labelledby="fee-rate-heading" className="mt-10">
      <h2 id="fee-rate-heading" className="text-xl font-semibold">
        アプリケーション手数料の率
      </h2>
      <p className="mt-4">
        今の率: {formatPercent(producer.applicationFeePercent)}
      </p>
      {canChange ? (
        <FeeRateForm
          producerId={producer.id}
          currentPercent={String(producer.applicationFeePercent)}
        />
      ) : (
        <p className="mt-2 text-sm text-gray-600">
          {producer.removedAt
            ? FEE_RATE_MESSAGES.removed
            : FEE_RATE_MESSAGES.not_owner}
        </p>
      )}

      <h3 className="mt-8 text-lg font-semibold">率を変えた記録</h3>
      {producer.feeRateChanges.length === 0 ? (
        <p className="mt-2">率を変えた記録はありません。</p>
      ) : (
        <ul className="mt-2 space-y-3">
          {producer.feeRateChanges.map((change) => (
            <li
              key={`${change.changedAt}-${change.newPercent}`}
              className="rounded border border-gray-300 p-3"
            >
              <p>
                {formatPercent(change.previousPercent)} →{" "}
                {formatPercent(change.newPercent)}
              </p>
              <p className="mt-1 text-sm">
                {formatDateTime(change.changedAt)}
                <br />
                操作した管理者: {change.changedByEmail ?? "外した管理者"}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// 2段階認証の手段の登録をすべて消す操作への入口(FR-234)と、消した記録(FR-254、SCR-007)。
// 消す操作は、オーナーとスタッフの両方が使える。確かめのページを経てから消す。役割が外れた生産者では、入口を示さない。
function SecondFactorSection({
  producer,
  removals,
}: {
  producer: ProducerDetail;
  removals: SecondFactorRemovalRecord[];
}) {
  return (
    <section aria-labelledby="second-factor-heading" className="mt-10">
      <h2 id="second-factor-heading" className="text-xl font-semibold">
        2段階認証
      </h2>
      {producer.removedAt === null ? (
        <>
          <p className="mt-4">
            生産者が、2段階認証の手段をすべてなくしてログインできないときと、アカウントを他人に使われたおそれがあるときに、手段の登録をすべて消します。
          </p>
          <p className="mt-4">
            <Link
              href={secondFactorRemovalPath(producer.id)}
              className="text-blue-700 underline"
            >
              2段階認証の手段の登録をすべて消す
            </Link>
          </p>
        </>
      ) : (
        <p className="mt-4 text-sm text-gray-600">
          {SECOND_FACTOR_REMOVAL_MESSAGES.removed}
        </p>
      )}

      <h3 className="mt-8 text-lg font-semibold">手段の登録を消した記録</h3>
      {removals.length === 0 ? (
        <p className="mt-2">手段の登録を消した記録はありません。</p>
      ) : (
        <ul className="mt-2 space-y-3">
          {removals.map((removal, index) => (
            <li
              key={`${removal.removedAt}-${index}`}
              className="rounded border border-gray-300 p-3"
            >
              <p>{formatDateTime(removal.removedAt)}</p>
              <p className="mt-1 text-sm">
                操作した管理者: {removal.removedByEmail ?? "外した管理者"}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
