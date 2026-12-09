import type Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";

import { producerIdentity, readProducerIdentity } from "./producer-identity";

// 生産者が Stripe に登録した情報から、特定商取引法に基づく表記に使う項目だけを取り出す処理(IF-110、FR-282)を、
// Stripe を置き換えて確かめる。個人のアカウントの形は、開発のサンドボックスで読んだ結果(ADR-0009 の「更新」の行)に合わせた。

type Account = Pick<Stripe.V2.Core.Account, "identity">;

const kanjiAddress = {
  country: "JP",
  postal_code: "１０００００１",
  state: "東京都",
  city: "千代田区",
  town: "千代田",
  line1: "1-1",
  line2: "テストビル 2階",
};

const individualAccount = {
  identity: {
    country: "JP",
    entity_type: "individual",
    business_details: {
      address: { country: "JP", postal_code: "1000001" },
      script_addresses: { kanji: kanjiAddress },
      phone: "+81312345678",
    },
    individual: {
      // 表記に使わない項目。返さないことを確かめる。
      date_of_birth: { day: 1, month: 1, year: 1901 },
      email: "test-producer@example.com",
      phone: "+819011112222",
      address: { country: "JP", postal_code: "9000001" },
      script_names: {
        kanji: { surname: "山田", given_name: "花子" },
        kana: { surname: "ヤマダ", given_name: "ハナコ" },
      },
    },
  },
} as unknown as Account;

describe("producerIdentity", () => {
  it("個人のアカウントから、氏名、事業の住所、事業の電話番号だけを返す", () => {
    const result = producerIdentity(individualAccount, null);
    expect(result).toEqual({
      entityType: "individual",
      name: "山田 花子",
      representativeName: null,
      address: {
        postalCode: "１０００００１",
        state: "東京都",
        city: "千代田区",
        town: "千代田",
        line1: "1-1",
        line2: "テストビル 2階",
      },
      phone: "+81312345678",
    });
    // 生年月日、メールアドレス、代表者個人の電話番号と住所は、返す値のどこにも入らない。
    const text = JSON.stringify(result);
    expect(text).not.toContain("1901");
    expect(text).not.toContain("example.com");
    expect(text).not.toContain("+819011112222");
    expect(text).not.toContain("9000001");
  });

  it("漢字の表記がないときは、もとの氏名と住所を使う", () => {
    const account = {
      identity: {
        entity_type: "individual",
        business_details: {
          address: { postal_code: "1000001", state: "東京都", line1: "1-1" },
        },
        individual: { surname: "山田", given_name: "太郎" },
      },
    } as unknown as Account;
    expect(producerIdentity(account, null)).toMatchObject({
      name: "山田 太郎",
      address: { postalCode: "1000001", state: "東京都", line1: "1-1" },
      phone: null,
    });
  });

  it("法人のアカウントからは、名称と、代表者の氏名を返す", () => {
    const account = {
      identity: {
        entity_type: "company",
        business_details: {
          registered_name: "Test Farm Inc.",
          script_names: { kanji: { registered_name: "株式会社 テスト農園" } },
          script_addresses: { kanji: kanjiAddress },
          phone: "+81312345678",
        },
      },
    } as unknown as Account;
    const representative = {
      script_names: { kanji: { surname: "山田", given_name: "太郎" } },
    } as unknown as Stripe.V2.Core.AccountPerson;
    expect(producerIdentity(account, representative)).toMatchObject({
      entityType: "company",
      name: "株式会社 テスト農園",
      representativeName: "山田 太郎",
    });
  });

  it("法人で、漢字の名称と代表者がないときは、もとの名称を使い、代表者の氏名は null にする", () => {
    const account = {
      identity: {
        entity_type: "company",
        business_details: { registered_name: "Test Farm Inc." },
      },
    } as unknown as Account;
    expect(producerIdentity(account, null)).toMatchObject({
      name: "Test Farm Inc.",
      representativeName: null,
    });
  });

  it("事業形態がまだないとき、個人と法人のほかのとき、identity がないときは、どの項目も null にする", () => {
    const empty = {
      entityType: null,
      name: null,
      representativeName: null,
      address: {
        postalCode: null,
        state: null,
        city: null,
        town: null,
        line1: null,
        line2: null,
      },
      phone: null,
    };
    expect(producerIdentity({} as Account, null)).toEqual(empty);
    expect(
      producerIdentity(
        { identity: { entity_type: "non_profit" } } as unknown as Account,
        null,
      ),
    ).toEqual(empty);
  });
});

// Stripe のクライアントを置き換える。persons.list は、for await で読める形で返す。
function fakeStripe(account: Account, persons: unknown[] = []) {
  const retrieve = vi.fn(async () => account);
  const list = vi.fn(() => ({
    async *[Symbol.asyncIterator]() {
      yield* persons;
    },
  }));
  const stripe = {
    v2: { core: { accounts: { retrieve, persons: { list } } } },
  } as unknown as Stripe;
  return { stripe, retrieve, list };
}

describe("readProducerIdentity", () => {
  it("個人のアカウントは、identity だけを指定して読み、代表者は読まない", async () => {
    const fake = fakeStripe(individualAccount);
    const result = await readProducerIdentity(fake.stripe, "acct_1");
    expect(result.name).toBe("山田 花子");
    expect(fake.retrieve).toHaveBeenCalledWith("acct_1", {
      include: ["identity"],
    });
    expect(fake.list).not.toHaveBeenCalled();
  });

  it("法人のアカウントは、代表者の印が付いた人の氏名を読む", async () => {
    const account = {
      identity: {
        entity_type: "company",
        business_details: { registered_name: "株式会社 テスト農園" },
      },
    } as unknown as Account;
    const fake = fakeStripe(account, [
      {
        relationship: { representative: false },
        surname: "佐藤",
        given_name: "次郎",
      },
      {
        relationship: { representative: true },
        surname: "山田",
        given_name: "太郎",
      },
    ]);
    const result = await readProducerIdentity(fake.stripe, "acct_2");
    expect(result.representativeName).toBe("山田 太郎");
    expect(fake.list).toHaveBeenCalledWith("acct_2");
  });

  it("法人で、代表者の印が付いた人がいないときは、代表者の氏名を null にする", async () => {
    const account = {
      identity: { entity_type: "company" },
    } as unknown as Account;
    const fake = fakeStripe(account, [
      { relationship: { representative: false }, surname: "佐藤" },
    ]);
    expect(
      (await readProducerIdentity(fake.stripe, "acct_3")).representativeName,
    ).toBeNull();
  });

  it("Stripe の誤りは、そのまま投げる", async () => {
    const error = new Error("stripe");
    const stripe = {
      v2: {
        core: {
          accounts: {
            retrieve: vi.fn(async () => {
              throw error;
            }),
          },
        },
      },
    } as unknown as Stripe;
    await expect(readProducerIdentity(stripe, "acct_1")).rejects.toBe(error);
  });
});
