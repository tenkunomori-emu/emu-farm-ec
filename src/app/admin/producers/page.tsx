import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ADMIN_HOME_PATH } from "@/modules/account";
import {
  listOpenProducerInvitations,
  listProducers,
  type OpenInvitation,
  type ProducerSummary,
} from "@/modules/producer";

import { adminAccessToken } from "../access-token";
import { cancelInvitation, resendInvitation } from "./actions";
import { InvitationForm } from "./invitation-form";
import { INVITATION_RESULTS, producerDetailPath } from "./state";

export const metadata: Metadata = {
  title: "生産者の一覧",
  robots: { index: false, follow: false },
};

// 生産者の一覧(SCR-047)。生産者を並べ、生産者の詳細(SCR-048)へ移る(FR-196)。
// 生産者の招待を送り、まだ受けられていない招待を送り直し、取り消す(FR-001、FR-219、FR-230、FR-231)。
// 2段階目を終えた管理者だけが開ける(AUTH-008、AUTH-013)。
export default function ProducersPage({
  searchParams,
}: PageProps<"/admin/producers">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <h1 className="text-2xl font-semibold">生産者の一覧</h1>
      <p className="mt-4">
        <Link href={ADMIN_HOME_PATH} className="text-blue-700 underline">
          管理者の画面に戻る
        </Link>
      </p>
      {/* ログインの状態は、求めのたびに確かめるため、Suspense の中で読む(Next.js の Cache Components) */}
      <Suspense>
        <Producers searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Producers({
  searchParams,
}: Pick<PageProps<"/admin/producers">, "searchParams">) {
  const accessToken = await adminAccessToken();
  const [producers, invitations] = await Promise.all([
    listProducers(accessToken),
    listOpenProducerInvitations(accessToken),
  ]);
  const { result } = await searchParams;
  const message =
    typeof result === "string" && Object.hasOwn(INVITATION_RESULTS, result)
      ? INVITATION_RESULTS[result as keyof typeof INVITATION_RESULTS]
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

      <section aria-labelledby="producers-heading" className="mt-8">
        <h2 id="producers-heading" className="text-xl font-semibold">
          生産者
        </h2>
        {producers.length === 0 ? (
          <p className="mt-4">生産者は、まだいません。</p>
        ) : (
          <ul className="mt-4 space-y-4">
            {producers.map((producer) => (
              <ProducerItem key={producer.id} producer={producer} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="producer-invitation-heading" className="mt-10">
        <h2 id="producer-invitation-heading" className="text-xl font-semibold">
          生産者を招待する
        </h2>
        <InvitationForm />
      </section>

      <section aria-labelledby="open-invitations-heading" className="mt-10">
        <h2 id="open-invitations-heading" className="text-xl font-semibold">
          まだ受けられていない招待
        </h2>
        {invitations.length === 0 ? (
          <p className="mt-4">まだ受けられていない招待はありません。</p>
        ) : (
          <ul className="mt-4 space-y-4">
            {invitations.map((invitation) => (
              <InvitationItem key={invitation.id} invitation={invitation} />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

const dateTimeFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  dateStyle: "medium",
  timeStyle: "short",
});

// 役割が外れた生産者も示し、外れた日時を示す(FR-196)。メールアドレスがないのは、会員のアカウントが消えたとき(退会)である。
function ProducerItem({ producer }: { producer: ProducerSummary }) {
  const label = producer.email ?? "メールアドレスなし(退会した会員)";
  return (
    <li className="rounded border border-gray-300 p-4">
      <Link
        href={producerDetailPath(producer.id)}
        className="font-semibold break-all text-blue-700 underline"
      >
        {label}
      </Link>
      <p className="mt-1 text-sm">
        役割が付いた日時:{" "}
        {dateTimeFormat.format(new Date(producer.roleGrantedAt))}
        {producer.removedAt && (
          <>
            <br />
            役割が外れた日時:{" "}
            {dateTimeFormat.format(new Date(producer.removedAt))}
          </>
        )}
      </p>
    </li>
  );
}

function InvitationItem({ invitation }: { invitation: OpenInvitation }) {
  const headingId = `invitation-${invitation.id}`;
  return (
    <li
      aria-labelledby={headingId}
      className="rounded border border-gray-300 p-4"
    >
      <p id={headingId} className="font-semibold break-all">
        {invitation.email}
      </p>
      <p className="mt-1 text-sm">
        最後に送った日時:{" "}
        {dateTimeFormat.format(new Date(invitation.lastSentAt))}
        <br />
        招待した日時: {dateTimeFormat.format(new Date(invitation.invitedAt))}
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <form action={resendInvitation}>
          <input type="hidden" name="invitationId" value={invitation.id} />
          <button type="submit" className="text-blue-700 underline">
            送り直す
          </button>
        </form>
        <form action={cancelInvitation}>
          <input type="hidden" name="invitationId" value={invitation.id} />
          <button type="submit" className="text-red-700 underline">
            取り消す
          </button>
        </form>
      </div>
    </li>
  );
}
