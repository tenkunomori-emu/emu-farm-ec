import type { Metadata } from "next";
import { Suspense } from "react";

import { requireProducer } from "@/lib/current-producer";
import {
  DISPLAY_NAME_MAX_LENGTH,
  getProducerLegalNoticeDefaults,
  getProducerProfile,
  INTRODUCTION_MAX_LENGTH,
  REPRESENTATIVE_NAME_MAX_LENGTH,
  SELLER_ADDRESS_LINE_MAX_LENGTH,
  SELLER_BUILDING_MAX_LENGTH,
  SELLER_NAME_MAX_LENGTH,
} from "@/modules/producer";

import { ProducerNav } from "../producer-nav";
import {
  LegalNoticeForm,
  PageForm,
  type ProfileFormLimits,
  ShippingOriginForm,
  YamatoCreditContractForm,
} from "./profile-forms";
import { PROFILE_PATH, PROFILE_RESULTS } from "./state";

export const metadata: Metadata = {
  title: "生産者の情報",
};

const limits: ProfileFormLimits = {
  sellerNameMaxLength: SELLER_NAME_MAX_LENGTH,
  representativeNameMaxLength: REPRESENTATIVE_NAME_MAX_LENGTH,
  addressLineMaxLength: SELLER_ADDRESS_LINE_MAX_LENGTH,
  buildingMaxLength: SELLER_BUILDING_MAX_LENGTH,
  displayNameMaxLength: DISPLAY_NAME_MAX_LENGTH,
  introductionMaxLength: INTRODUCTION_MAX_LENGTH,
};

// 生産者の情報(SCR-039)。特定商取引法に基づく表記(FR-012)、生産者のページの情報(FR-014)、発送元の都道府県(FR-028)、
// ヤマト運輸との掛売り契約の有無(FR-286)を登録し、更新する。表記の入力欄には、生産者が Stripe に登録した情報を、最初の値として入れる(FR-282)。どれも、だれでも読める公開の情報の表に置く。掛売り契約の有無は、地域別の送料を求めるために使い、購入者が見るページ(生産者のページ(SCR-010)、表記のページ(SCR-011)、商品ページ)には示さない。
export default function ProducerProfilePage({
  searchParams,
}: PageProps<"/producer/profile">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      {/* ログインの状態と生産者の役割は、求めのたびに確かめるため、Suspense の中で読む(Next.js の Cache Components)。
          見出しも中に置き、生産者でない会員には、生産者の画面の見出しを示さない */}
      <Suspense>
        <ProducerProfile searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function ProducerProfile({
  searchParams,
}: Pick<PageProps<"/producer/profile">, "searchParams">) {
  const { accessToken, producer } = await requireProducer(PROFILE_PATH);
  const profile = await getProducerProfile(accessToken, producer.producerId);
  if (!profile) {
    // 行は、生産者の役割が付くときに作るため、役割が外れていない生産者では起きない。
    throw new Error("生産者の公開の情報の行がありません");
  }
  const { result } = await searchParams;
  const message =
    typeof result === "string" && Object.hasOwn(PROFILE_RESULTS, result)
      ? PROFILE_RESULTS[result as keyof typeof PROFILE_RESULTS]
      : null;
  const notice = profile.legalNotice;
  // Next.js は、前に開いたページを見えない状態で残し、フォームの状態(useState)も残す。
  // 保存した値が変わったときに、フォームを作り直すため、最初の値を key にする。
  // 表記をまだ保存していない生産者には、Stripe に登録した情報を、入力欄の最初の値として示す(FR-282)。
  // 保存した表記がある生産者には、保存した値を示し、Stripe からは読まない。
  const legalNoticeInitial = notice
    ? {
        sellerType: notice.sellerType,
        sellerName: notice.sellerName,
        representativeName: notice.representativeName ?? "",
        postalCode: notice.postalCode,
        prefectureCode: String(notice.prefectureCode),
        addressLine: notice.addressLine,
        building: notice.building ?? "",
        phone: notice.phone,
      }
    : await getProducerLegalNoticeDefaults(producer.stripeAccountId);
  const prefilled =
    notice === null &&
    Object.values(legalNoticeInitial).some((value) => value !== "");
  const pageInitial = {
    displayName: profile.displayName ?? "",
    introduction: profile.introduction ?? "",
  };
  const yamatoCreditContractInitial = {
    hasContract:
      profile.yamatoCreditContract === null
        ? ""
        : profile.yamatoCreditContract
          ? "yes"
          : "no",
  };
  const shippingOriginInitial = {
    prefectureCode:
      profile.shippingPrefectureCode === null
        ? ""
        : String(profile.shippingPrefectureCode),
  };

  return (
    <>
      <h1 className="text-2xl font-semibold">生産者の情報</h1>
      <ProducerNav current={PROFILE_PATH} />
      {message && (
        <p
          role="status"
          className="mt-6 rounded border border-gray-300 bg-gray-50 p-3"
        >
          {message}
        </p>
      )}

      <section aria-labelledby="legal-notice-heading" className="mt-8">
        <h2 id="legal-notice-heading" className="text-xl font-semibold">
          特定商取引法に基づく表記
        </h2>
        <p className="mt-2 text-sm text-gray-700">
          購入者が商品を買う前に確かめられるよう、サイトで公開されます。表記を入れるまでは、商品を出品できません。
        </p>
        <LegalNoticeForm
          key={JSON.stringify(legalNoticeInitial)}
          initial={legalNoticeInitial}
          prefilled={prefilled}
          limits={limits}
        />
      </section>

      <section aria-labelledby="producer-page-heading" className="mt-10">
        <h2 id="producer-page-heading" className="text-xl font-semibold">
          生産者のページ
        </h2>
        <p className="mt-2 text-sm text-gray-700">
          生産者(販売者)のページで公開されます。
        </p>
        <PageForm
          key={JSON.stringify(pageInitial)}
          initial={pageInitial}
          limits={limits}
        />
      </section>

      <section aria-labelledby="shipping-origin-heading" className="mt-10">
        <h2 id="shipping-origin-heading" className="text-xl font-semibold">
          発送元
        </h2>
        <p className="mt-2 text-sm text-gray-700">
          ヤマト運輸の基本料金は、発送元の都道府県と、送り先の都道府県で決まります。発送元を入れるまでは、商品を出品できません。
        </p>
        <ShippingOriginForm
          key={JSON.stringify(shippingOriginInitial)}
          initial={shippingOriginInitial}
        />
      </section>

      <section
        aria-labelledby="yamato-credit-contract-heading"
        className="mt-10"
      >
        <h2
          id="yamato-credit-contract-heading"
          className="text-xl font-semibold"
        >
          ヤマト運輸との掛売り契約
        </h2>
        <p className="mt-2 text-sm text-gray-700">
          送料の決め方が「地域別(ヤマト運輸の基本料金)」の商品で、発送元と同じ都道府県に送るときの送料に使います。結んでいない場合は、ヤマト運輸の同一都道府県内運賃になります(同一都道府県内運賃がない発送元を除きます)。結んでいる場合と、答えるまでは、通常の運賃になります。購入者が見るページには表示されません。
        </p>
        <YamatoCreditContractForm
          key={JSON.stringify(yamatoCreditContractInitial)}
          initial={yamatoCreditContractInitial}
        />
      </section>
    </>
  );
}
