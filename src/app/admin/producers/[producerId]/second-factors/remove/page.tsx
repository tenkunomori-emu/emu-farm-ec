import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { getProducerDetail } from "@/modules/producer";

import { adminAccessToken } from "../../../../access-token";
import {
  FEE_RATE_MESSAGES,
  producerDetailPath,
  PRODUCERS_PATH,
  SECOND_FACTOR_REMOVAL_MESSAGES,
} from "../../../state";
import { submitSecondFactorRemoval } from "../../actions";
import { RemoveButton } from "./remove-button";

export const metadata: Metadata = {
  title: "2段階認証の手段の登録をすべて消す",
  robots: { index: false, follow: false },
};

// 生産者の2段階認証の手段の登録をすべて消す前の、確かめのページ(SCR-048 の操作。FR-234)。
// 消すと、守りを1つ外し、その人のログインをすべて終わらせるため(FR-245)、何が起きるかを示し、もう一度押してから消す。
// 開いただけでは、何も変えない。消すのは、送り元を確かめる Server Actions で受ける(AUTH-002)。
// 2段階目を終えた管理者だけが開ける(AUTH-008、AUTH-013)。オーナーとスタッフの両方が使える。
export default function SecondFactorRemovalPage({
  params,
}: PageProps<"/admin/producers/[producerId]/second-factors/remove">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">
        2段階認証の手段の登録をすべて消す
      </h1>
      {/* ログインの状態は、求めのたびに確かめるため、Suspense の中で読む(Next.js の Cache Components) */}
      <Suspense>
        <Confirmation params={params} />
      </Suspense>
    </main>
  );
}

async function Confirmation({
  params,
}: Pick<
  PageProps<"/admin/producers/[producerId]/second-factors/remove">,
  "params"
>) {
  const accessToken = await adminAccessToken();
  const { producerId } = await params;
  const producer = await getProducerDetail(accessToken, producerId);
  // 記録にない生産者は、このページの中に、見つからないと示す(生産者の詳細のページと同じ形)。
  if (!producer) {
    return (
      <>
        <p role="alert" className="mt-6">
          {FEE_RATE_MESSAGES.not_found}
        </p>
        <p className="mt-4">
          <Link href={PRODUCERS_PATH} className="text-blue-700 underline">
            生産者の一覧に戻る
          </Link>
        </p>
      </>
    );
  }
  const backLink = (
    <p className="mt-6">
      <Link
        href={producerDetailPath(producer.id)}
        className="text-blue-700 underline"
      >
        消さずに、生産者の詳細に戻る
      </Link>
    </p>
  );
  if (producer.removedAt) {
    return (
      <>
        <p role="alert" className="mt-6">
          {SECOND_FACTOR_REMOVAL_MESSAGES.removed}
        </p>
        {backLink}
      </>
    );
  }

  return (
    <>
      <dl className="mt-6">
        <dt className="text-sm text-gray-600">生産者のメールアドレス</dt>
        <dd className="break-all">{producer.email ?? "なし"}</dd>
      </dl>
      <p className="mt-6">消すと、次のことが起きます。</p>
      <ul className="mt-2 list-disc space-y-1 pl-6">
        <li>この生産者の2段階認証の手段の登録が、すべて消えます。</li>
        <li>この生産者のログインが、すべて終わります。</li>
        <li>この生産者に、消したことを知らせるメールが届きます。</li>
        <li>
          この生産者は、次のログインで、メールに届くリンクから、手段を登録し直します。
        </li>
        <li>消した日時と、操作した管理者が記録されます。</li>
      </ul>
      <p className="mt-4">
        消す前に、依頼した人が生産者の本人であることを確かめてください。
      </p>
      <form action={submitSecondFactorRemoval} className="mt-6">
        <input type="hidden" name="producerId" value={producer.id} />
        <RemoveButton />
      </form>
      {backLink}
    </>
  );
}
