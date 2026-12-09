import type Stripe from "stripe";

// 生産者が Stripe に登録した情報のうち、特定商取引法に基づく表記の入力欄の最初の値に使う項目だけを読む(基本設計書の IF-110、FR-282)。
// 読むのは、個人か法人か、氏名(名称)、法人の代表者の氏名、事業の住所、事業の電話番号だけである。生年月日、代表者個人の住所、
// メールアドレスなど、ほかの項目は返さない。データベースは書かず、読んだ値を、頼んだ「生産者」に返す(SYS-046)。
// 値は、Stripe が返したままの文字である。入力欄に合う形(都道府県の番号、0で始まる電話番号など)に直すのは、「生産者」が行う。
//
// 個人のアカウントで、これらが返ることは、開発のサンドボックスで確かめた(ADR-0009 の「更新」の行)。日本のアカウントの氏名と住所は、
// 漢字の表記(script_names.kanji、script_addresses.kanji)に入る。漢字の表記がないときは、もとの項目を使う。

export type ProducerIdentity = {
  // Stripe の事業形態。individual は個人、company は法人。そのほかと、まだ入れていないときは null。
  entityType: "individual" | "company" | null;
  // 個人は氏名(姓と名)、法人は名称。
  name: string | null;
  // 法人の代表者の氏名。個人のときは null。
  representativeName: string | null;
  address: {
    postalCode: string | null;
    // 都道府県の名前(例: 東京都)。
    state: string | null;
    city: string | null;
    town: string | null;
    line1: string | null;
    line2: string | null;
  };
  phone: string | null;
};

type PersonName = {
  surname?: string | null;
  given_name?: string | null;
} | null;

// 姓と名を、空白でつなぐ。どちらもないときは null。
function fullName(name: PersonName | undefined): string | null {
  const parts = [name?.surname, name?.given_name].filter(
    (part): part is string => typeof part === "string" && part !== "",
  );
  return parts.length > 0 ? parts.join(" ") : null;
}

function text(value: string | null | undefined): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

// アカウントと、法人の代表者(いれば)から、表記に使う項目だけを取り出す。
export function producerIdentity(
  account: Pick<Stripe.V2.Core.Account, "identity">,
  representative: Pick<
    Stripe.V2.Core.AccountPerson,
    "surname" | "given_name" | "script_names"
  > | null,
): ProducerIdentity {
  const identity = account.identity;
  const business = identity?.business_details;
  const rawType: string | null | undefined = identity?.entity_type;
  const entityType =
    rawType === "individual" || rawType === "company" ? rawType : null;
  const address = business?.script_addresses?.kanji ?? business?.address;

  const individual = identity?.individual;
  const name =
    entityType === "individual"
      ? (fullName(individual?.script_names?.kanji) ?? fullName(individual))
      : entityType === "company"
        ? (text(business?.script_names?.kanji?.registered_name) ??
          text(business?.registered_name))
        : null;

  return {
    entityType,
    name,
    representativeName:
      entityType === "company"
        ? (fullName(representative?.script_names?.kanji) ??
          fullName(representative))
        : null,
    address: {
      postalCode: text(address?.postal_code),
      state: text(address?.state),
      city: text(address?.city),
      town: text(address?.town),
      line1: text(address?.line1),
      line2: text(address?.line2),
    },
    phone: text(business?.phone),
  };
}

// 生産者の Stripe のアカウントから、表記に使う項目を読む。法人のときは、代表者も読む。Stripe の誤りは、そのまま投げる。
export async function readProducerIdentity(
  stripe: Stripe,
  accountId: string,
): Promise<ProducerIdentity> {
  const account = await stripe.v2.core.accounts.retrieve(accountId, {
    include: ["identity"],
  });
  let representative: Stripe.V2.Core.AccountPerson | null = null;
  if (account.identity?.entity_type === "company") {
    for await (const person of stripe.v2.core.accounts.persons.list(
      accountId,
    )) {
      if (person.relationship?.representative) {
        representative = person;
        break;
      }
    }
  }
  return producerIdentity(account, representative);
}
