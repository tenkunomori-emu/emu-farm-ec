import type { Metadata } from "next";
import { Suspense } from "react";

import { PASSWORD_MIN_LENGTH } from "@/modules/account";
import { checkProducerInvitationLink } from "@/modules/producer";

import { ConsentForm } from "./consent-form";
import { InvitationMessage } from "./invitation-message";
import { ReissueForm } from "./reissue-form";

export const metadata: Metadata = {
  title: "生産者の招待を受ける",
};

// 生産者の招待を受ける(SCR-032)。生産者の招待のメールのリンク(/producer-invitation?token=…)から開く。
// 開いたときは、リンクの状態を確かめるだけで、何も変えない(AUTH-017)。
// 使えるリンクでは同意のフォームを、期限の過ぎたリンクでは新しいリンクを送らせるフォームを出す(FR-229)。
export default function ProducerInvitationPage({
  searchParams,
}: PageProps<"/producer-invitation">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">生産者の招待を受ける</h1>
      {/* リンクの値は、求めのたびに変わるため、Suspense の中で読む(Next.js の Cache Components) */}
      <Suspense>
        <InvitationWithToken searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function InvitationWithToken({
  searchParams,
}: Pick<PageProps<"/producer-invitation">, "searchParams">) {
  const { token } = await searchParams;
  const value = typeof token === "string" ? token : "";
  const link = await checkProducerInvitationLink(value);
  switch (link.status) {
    case "usable":
      return (
        <ConsentForm
          token={value}
          email={link.email}
          hasMember={link.hasMember}
          passwordMinLength={PASSWORD_MIN_LENGTH}
        />
      );
    case "expired":
      return <ReissueForm token={value} />;
    default:
      return <InvitationMessage status={link.status} />;
  }
}
