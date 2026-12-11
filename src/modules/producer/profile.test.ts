import { afterAll, describe, expect, it, vi } from "vitest";

import { createProducer } from "../../../tests/support/producer-fixtures";
import {
  createTestAnonClient,
  createTestSupabase,
} from "../../../tests/support/supabase";
import type { ProducerIdentity } from "../stripe";
import {
  EMPTY_LEGAL_NOTICE_INPUT,
  getProducerProfile,
  getPublicProducerProfile,
  type LegalNoticeDefaultsDeps,
  legalNoticeDefaults,
  type LegalNoticeInput,
  type ProducerProfileDeps,
  type PublicProducerProfileDeps,
  readLegalNoticeDefaults,
  saveLegalNotice,
  savePage,
  saveShippingOrigin,
  saveYamatoCreditContract,
  validateLegalNotice,
  validatePage,
  validateShippingOrigin,
  validateYamatoCreditContract,
} from "./profile";

// 生産者の公開の情報(Issue #326。FR-012、FR-014、FR-028)と、掛売り契約の有無(Issue #342。FR-286)。
// 入力の確かめと、データベースの結果を画面に返す結果へ分ける処理は、データベースを置き換えて確かめる。
// データベースの行ごとの決まりと書き込みの関数が、実際にその結果を返すこと(だれでも役割が外れていない生産者の行だけを読めること、
// 生産者が自分の行だけを書けること、表記の必要な項目が欠けると保存しないこと)は、pgTAP のテスト
// (supabase/tests/database/producer_profiles.test.sql)で確かめている。
// データの口に出していないスキーマ(private)の関数を呼べないことと、ログインしていない人の読み取りは、ローカルの Supabase で確かめる。

const ACCESS_TOKEN = "access-token";
const PRODUCER_ID = "30000000-0000-4000-8000-000000000001";

const validLegalNotice: LegalNoticeInput = {
  sellerType: "individual",
  sellerName: " 山田 太郎 ",
  representativeName: "",
  postalCode: "100-0001",
  prefectureCode: "13",
  addressLine: " 千代田区千代田1-1 ",
  building: "",
  phone: "03-1111-2222",
};

describe("validateLegalNotice", () => {
  it("個人の表記を、前後の空白とハイフンを外した形にする", () => {
    expect(validateLegalNotice(validLegalNotice)).toEqual({
      ok: true,
      value: {
        sellerType: "individual",
        sellerName: "山田 太郎",
        representativeName: null,
        postalCode: "1000001",
        prefectureCode: 13,
        addressLine: "千代田区千代田1-1",
        building: null,
        phone: "0311112222",
      },
    });
  });

  it("建物名は、入れたときだけ残す", () => {
    const result = validateLegalNotice({
      ...validLegalNotice,
      building: " テストビル 2階 ",
    });
    expect(result.ok && result.value.building).toBe("テストビル 2階");
  });

  it("個人のときは、代表者または責任者の氏名を入れられても捨てる", () => {
    const result = validateLegalNotice({
      ...validLegalNotice,
      representativeName: "山田 花子",
    });
    expect(result.ok && result.value.representativeName).toBeNull();
  });

  it("法人のときは、代表者または責任者の氏名を残す", () => {
    const result = validateLegalNotice({
      ...validLegalNotice,
      sellerType: "corporation",
      representativeName: " 山田 花子 ",
    });
    expect(result.ok && result.value.representativeName).toBe("山田 花子");
  });

  it("法人で、代表者または責任者の氏名が空のときは断る", () => {
    expect(
      validateLegalNotice({ ...validLegalNotice, sellerType: "corporation" }),
    ).toEqual({ ok: false, errors: { representativeName: "required" } });
  });

  it("必要な項目が空のときは、項目ごとに required を返す(建物名は、空でよい)", () => {
    expect(
      validateLegalNotice({
        sellerType: "",
        sellerName: " ",
        representativeName: "",
        postalCode: "",
        prefectureCode: "",
        addressLine: "",
        building: "",
        phone: "",
      }),
    ).toEqual({
      ok: false,
      errors: {
        sellerType: "required",
        sellerName: "required",
        postalCode: "required",
        prefectureCode: "required",
        addressLine: "required",
        phone: "required",
      },
    });
  });

  it("個人か法人かのほかの値は断る", () => {
    expect(
      validateLegalNotice({ ...validLegalNotice, sellerType: "other" }),
    ).toEqual({ ok: false, errors: { sellerType: "seller_type_invalid" } });
  });

  it("長すぎる氏名(名称)、代表者の氏名、市区町村と番地、建物名は断る", () => {
    expect(
      validateLegalNotice({
        ...validLegalNotice,
        sellerType: "corporation",
        sellerName: "あ".repeat(101),
        representativeName: "あ".repeat(51),
        addressLine: "あ".repeat(101),
        building: "あ".repeat(101),
      }),
    ).toEqual({
      ok: false,
      errors: {
        sellerName: "too_long",
        representativeName: "too_long",
        addressLine: "too_long",
        building: "too_long",
      },
    });
  });

  it("上限の長さちょうどの氏名(名称)、代表者の氏名、市区町村と番地、建物名は受け付ける", () => {
    const result = validateLegalNotice({
      ...validLegalNotice,
      sellerType: "corporation",
      sellerName: "あ".repeat(100),
      representativeName: "あ".repeat(50),
      addressLine: "あ".repeat(100),
      building: "あ".repeat(100),
    });
    expect(result.ok).toBe(true);
  });

  it("サロゲートペアの文字は1文字と数え、上限の長さちょうどなら受け付ける(データベースの char_length と同じ)", () => {
    expect(
      validateLegalNotice({
        ...validLegalNotice,
        sellerName: "𠮷".repeat(100),
      }).ok,
    ).toBe(true);
    expect(
      validateLegalNotice({
        ...validLegalNotice,
        building: "𠮷".repeat(100),
      }).ok,
    ).toBe(true);
    expect(
      validatePage({ displayName: "𠮷".repeat(50), introduction: "" }).ok,
    ).toBe(true);
    expect(
      validatePage({ displayName: "", introduction: "𠮷".repeat(2000) }).ok,
    ).toBe(true);
  });

  it("全角の郵便番号を、半角の数字に直す", () => {
    const result = validateLegalNotice({
      ...validLegalNotice,
      postalCode: "１００－０００１",
    });
    expect(result.ok && result.value.postalCode).toBe("1000001");
  });

  it("形の違う郵便番号は断る", () => {
    expect(
      validateLegalNotice({ ...validLegalNotice, postalCode: "100-001" }),
    ).toEqual({ ok: false, errors: { postalCode: "postal_code_invalid" } });
  });

  it.each(["0", "48", "x"])(
    "都道府県の番号でない %s の表記は断る",
    (prefectureCode) => {
      expect(
        validateLegalNotice({ ...validLegalNotice, prefectureCode }),
      ).toEqual({
        ok: false,
        errors: { prefectureCode: "prefecture_invalid" },
      });
    },
  );

  it("国番号付きの電話番号を、国内の形に直す", () => {
    const result = validateLegalNotice({
      ...validLegalNotice,
      phone: "+81 90-1111-2222",
    });
    expect(result.ok && result.value.phone).toBe("09011112222");
  });

  it("形の違う電話番号は断る", () => {
    expect(
      validateLegalNotice({ ...validLegalNotice, phone: "1111-2222" }),
    ).toEqual({ ok: false, errors: { phone: "phone_invalid" } });
  });
});

const identity: ProducerIdentity = {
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
};

describe("legalNoticeDefaults", () => {
  it("Stripe に登録した個人の情報を、入力欄の形に直す(FR-282)", () => {
    expect(legalNoticeDefaults(identity)).toEqual({
      sellerType: "individual",
      sellerName: "山田 花子",
      representativeName: "",
      postalCode: "1000001",
      prefectureCode: "13",
      addressLine: "千代田区千代田1-1",
      building: "テストビル 2階",
      phone: "0312345678",
    });
  });

  it("作った値は、そのまま確かめを通る", () => {
    expect(validateLegalNotice(legalNoticeDefaults(identity)).ok).toBe(true);
  });

  it("法人は、名称と代表者の氏名を入れる", () => {
    expect(
      legalNoticeDefaults({
        ...identity,
        entityType: "company",
        name: "株式会社 テスト農園",
        representativeName: "山田 太郎",
      }),
    ).toMatchObject({
      sellerType: "corporation",
      sellerName: "株式会社 テスト農園",
      representativeName: "山田 太郎",
    });
  });

  it("Stripe にない項目と、直せない値は、空にする", () => {
    expect(
      legalNoticeDefaults({
        entityType: null,
        name: null,
        representativeName: null,
        address: {
          postalCode: "123",
          state: "Tokyo",
          city: null,
          town: null,
          line1: null,
          line2: null,
        },
        phone: "+15551234567",
      }),
    ).toEqual(EMPTY_LEGAL_NOTICE_INPUT);
  });
  it("Stripe に何も登録していないときは、すべて空にする", () => {
    expect(
      legalNoticeDefaults({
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
      }),
    ).toEqual(EMPTY_LEGAL_NOTICE_INPUT);
  });
});

describe("readLegalNoticeDefaults", () => {
  function deps(read: () => Promise<ProducerIdentity>) {
    const readProducerIdentity = vi.fn(read);
    const d: LegalNoticeDefaultsDeps = {
      createStripeGateway: () => ({ readProducerIdentity }),
    };
    return { deps: d, readProducerIdentity };
  }

  it("生産者の Stripe のアカウントから読んだ情報で、最初の値を作る", async () => {
    const { deps: d, readProducerIdentity } = deps(async () => identity);
    expect(await readLegalNoticeDefaults(d, "acct_1")).toMatchObject({
      sellerName: "山田 花子",
      prefectureCode: "13",
    });
    expect(readProducerIdentity).toHaveBeenCalledWith("acct_1");
  });

  it("Stripe のアカウントがまだない生産者は、Stripe を呼ばず、空の値を返す", async () => {
    const { deps: d, readProducerIdentity } = deps(async () => identity);
    expect(await readLegalNoticeDefaults(d, null)).toEqual(
      EMPTY_LEGAL_NOTICE_INPUT,
    );
    expect(readProducerIdentity).not.toHaveBeenCalled();
  });

  it("Stripe から読めなかったときは、誤りを投げず、空の値を返す(画面は開ける)", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { deps: d } = deps(async () => {
      throw new Error("stripe");
    });
    expect(await readLegalNoticeDefaults(d, "acct_1")).toEqual(
      EMPTY_LEGAL_NOTICE_INPUT,
    );
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("Stripe の窓口を作れないとき(鍵の置き間違い)も、空の値を返す", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const d: LegalNoticeDefaultsDeps = {
      createStripeGateway: () => {
        throw new Error("blocked");
      },
    };
    expect(await readLegalNoticeDefaults(d, "acct_1")).toEqual(
      EMPTY_LEGAL_NOTICE_INPUT,
    );
    log.mockRestore();
  });
});

describe("validatePage", () => {
  it("前後の空白を外し、紹介文の中の改行は残す", () => {
    expect(
      validatePage({
        displayName: " 天空の森 ",
        introduction: "\n エミューを育てています。\n卵も出します。\n",
      }),
    ).toEqual({
      ok: true,
      value: {
        displayName: "天空の森",
        introduction: "エミューを育てています。\n卵も出します。",
      },
    });
  });

  it("空の項目は、空(null)にする", () => {
    expect(validatePage({ displayName: " ", introduction: "" })).toEqual({
      ok: true,
      value: { displayName: null, introduction: null },
    });
  });

  it("長すぎる表示名と紹介文は断る", () => {
    expect(
      validatePage({
        displayName: "あ".repeat(51),
        introduction: "あ".repeat(2001),
      }),
    ).toEqual({
      ok: false,
      errors: { displayName: "too_long", introduction: "too_long" },
    });
  });
});

describe("validateShippingOrigin", () => {
  it("都道府県の番号を受け付ける", () => {
    expect(validateShippingOrigin({ prefectureCode: "47" })).toEqual({
      ok: true,
      value: 47,
    });
  });

  it("空のときは断る", () => {
    expect(validateShippingOrigin({ prefectureCode: "" })).toEqual({
      ok: false,
      errors: { prefectureCode: "required" },
    });
  });

  it.each(["0", "48", "1.5", "x"])(
    "都道府県の番号でない %s は断る",
    (prefectureCode) => {
      expect(validateShippingOrigin({ prefectureCode })).toEqual({
        ok: false,
        errors: { prefectureCode: "prefecture_invalid" },
      });
    },
  );
});

describe("validateYamatoCreditContract", () => {
  it("「結んでいる」は true、「結んでいない」は false にする", () => {
    expect(validateYamatoCreditContract({ hasContract: "yes" })).toEqual({
      ok: true,
      value: true,
    });
    expect(validateYamatoCreditContract({ hasContract: "no" })).toEqual({
      ok: true,
      value: false,
    });
  });

  it.each(["", "true", "x"])(
    "どちらも選んでいないとき(%s)は断る",
    (hasContract) => {
      expect(validateYamatoCreditContract({ hasContract })).toEqual({
        ok: false,
        errors: { hasContract: "choice_required" },
      });
    },
  );
});

type Result = { data: unknown; error: unknown };

// その人のログインの状態のクライアントを置き換える。表の読み取りと、データベースの関数の呼び出しに、決めた結果を返す。
function fakeUserClient(result: Result) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    maybeSingle: vi.fn(async () => result),
  };
  const from = vi.fn(() => query);
  const rpc = vi.fn(async () => result);
  const createUserClient = vi.fn(() => ({ from, rpc }));
  const deps = { createUserClient } as unknown as ProducerProfileDeps;
  return { deps, createUserClient, from, query, rpc };
}

describe("getProducerProfile", () => {
  const row = {
    producer_id: PRODUCER_ID,
    display_name: "天空の森",
    introduction: null,
    seller_type: "corporation",
    seller_name: "株式会社 天空",
    representative_name: "山田 花子",
    postal_code: "1000001",
    prefecture_code: 13,
    address_line: "千代田区千代田1-1",
    building: null,
    phone: "0311112222",
    shipping_prefecture_code: 13,
    yamato_credit_contract: false,
  };

  it("その人のアクセストークンで、その生産者の行を読む", async () => {
    const fake = fakeUserClient({ data: row, error: null });
    expect(
      await getProducerProfile(fake.deps, ACCESS_TOKEN, PRODUCER_ID),
    ).toEqual({
      producerId: PRODUCER_ID,
      displayName: "天空の森",
      introduction: null,
      legalNotice: {
        sellerType: "corporation",
        sellerName: "株式会社 天空",
        representativeName: "山田 花子",
        postalCode: "1000001",
        prefectureCode: 13,
        addressLine: "千代田区千代田1-1",
        building: null,
        phone: "0311112222",
      },
      shippingPrefectureCode: 13,
      yamatoCreditContract: false,
    });
    expect(fake.createUserClient).toHaveBeenCalledWith(ACCESS_TOKEN);
    expect(fake.from).toHaveBeenCalledWith("producer_profiles");
    expect(fake.query.eq).toHaveBeenCalledWith("producer_id", PRODUCER_ID);
  });

  it("表記をまだ入れていない生産者は、表記を null にする", async () => {
    const fake = fakeUserClient({
      data: {
        ...row,
        seller_type: null,
        seller_name: null,
        representative_name: null,
        postal_code: null,
        prefecture_code: null,
        address_line: null,
        building: null,
        phone: null,
      },
      error: null,
    });
    const profile = await getProducerProfile(
      fake.deps,
      ACCESS_TOKEN,
      PRODUCER_ID,
    );
    expect(profile?.legalNotice).toBeNull();
  });

  it("読めない生産者には null を返す", async () => {
    const fake = fakeUserClient({ data: null, error: null });
    expect(
      await getProducerProfile(fake.deps, ACCESS_TOKEN, PRODUCER_ID),
    ).toBeNull();
  });

  it("読み取りの誤りは、そのまま投げる", async () => {
    const error = new Error("db");
    const fake = fakeUserClient({ data: null, error });
    await expect(
      getProducerProfile(fake.deps, ACCESS_TOKEN, PRODUCER_ID),
    ).rejects.toBe(error);
  });
});

describe("getPublicProducerProfile", () => {
  const row = {
    producer_id: PRODUCER_ID,
    display_name: "天空の森",
    introduction: "紹介",
    seller_type: "individual",
    seller_name: "山田 太郎",
    representative_name: null,
    postal_code: "1000001",
    prefecture_code: 13,
    address_line: "千代田区千代田1-1",
    building: null,
    phone: "0311112222",
    shipping_prefecture_code: null,
    yamato_credit_contract: null,
  };

  function fakePublicClient(result: Result) {
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      maybeSingle: vi.fn(async () => result),
    };
    const from = vi.fn(() => query);
    const createPublicClient = vi.fn(() => ({ from }));
    const deps = { createPublicClient } as unknown as PublicProducerProfileDeps;
    return { deps, createPublicClient, from, query };
  }

  it("ログインしていない人の立場で、その生産者の行を読む(FR-210)", async () => {
    const fake = fakePublicClient({ data: row, error: null });
    const profile = await getPublicProducerProfile(fake.deps, PRODUCER_ID);
    expect(profile?.displayName).toBe("天空の森");
    expect(profile?.legalNotice?.sellerName).toBe("山田 太郎");
    expect(fake.createPublicClient).toHaveBeenCalledWith();
    expect(fake.from).toHaveBeenCalledWith("producer_profiles");
    expect(fake.query.eq).toHaveBeenCalledWith("producer_id", PRODUCER_ID);
  });

  it("読めない生産者(役割が外れた生産者、記録にない生産者)には null を返す(FR-163)", async () => {
    const fake = fakePublicClient({ data: null, error: null });
    expect(await getPublicProducerProfile(fake.deps, PRODUCER_ID)).toBeNull();
  });

  it("生産者の id の形でない値は、データベースを呼ばずに null を返す", async () => {
    const fake = fakePublicClient({ data: row, error: null });
    expect(await getPublicProducerProfile(fake.deps, "abc")).toBeNull();
    expect(
      await getPublicProducerProfile(fake.deps, `${PRODUCER_ID}x`),
    ).toBeNull();
    expect(fake.createPublicClient).not.toHaveBeenCalled();
  });

  it("読み取りの誤りは、そのまま投げる", async () => {
    const error = new Error("db");
    const fake = fakePublicClient({ data: null, error });
    await expect(getPublicProducerProfile(fake.deps, PRODUCER_ID)).rejects.toBe(
      error,
    );
  });
});

describe("公開の情報の保存", () => {
  it("表記は、その人のアクセストークンで書き込みの関数を呼ぶ。個人のときは代表者の氏名を、建物名がないときは建物名を、渡さない", async () => {
    const fake = fakeUserClient({ data: "saved", error: null });
    expect(
      await saveLegalNotice(fake.deps, ACCESS_TOKEN, {
        sellerType: "individual",
        sellerName: "山田 太郎",
        representativeName: null,
        postalCode: "1000001",
        prefectureCode: 13,
        addressLine: "千代田区千代田1-1",
        building: null,
        phone: "0311112222",
      }),
    ).toBe("saved");
    expect(fake.createUserClient).toHaveBeenCalledWith(ACCESS_TOKEN);
    expect(fake.rpc).toHaveBeenCalledWith("producer_save_legal_notice", {
      p_seller_type: "individual",
      p_seller_name: "山田 太郎",
      p_postal_code: "1000001",
      p_prefecture_code: 13,
      p_address_line: "千代田区千代田1-1",
      p_phone: "0311112222",
    });
  });

  it("法人の表記は、代表者または責任者の氏名を渡し、建物名があれば渡す", async () => {
    const fake = fakeUserClient({ data: "saved", error: null });
    await saveLegalNotice(fake.deps, ACCESS_TOKEN, {
      sellerType: "corporation",
      sellerName: "株式会社 天空",
      representativeName: "山田 花子",
      postalCode: "1000001",
      prefectureCode: 13,
      addressLine: "千代田区千代田1-1",
      building: "テストビル 2階",
      phone: "0311112222",
    });
    expect(fake.rpc).toHaveBeenCalledWith(
      "producer_save_legal_notice",
      expect.objectContaining({
        p_representative_name: "山田 花子",
        p_building: "テストビル 2階",
      }),
    );
  });

  it("生産者のページの情報は、空の項目を渡さない(データベースで空にする)", async () => {
    const fake = fakeUserClient({ data: "saved", error: null });
    await savePage(fake.deps, ACCESS_TOKEN, {
      displayName: null,
      introduction: null,
    });
    expect(fake.rpc).toHaveBeenCalledWith("producer_save_page", {});
  });

  it("生産者のページの情報は、入れた項目を渡す", async () => {
    const fake = fakeUserClient({ data: "saved", error: null });
    await savePage(fake.deps, ACCESS_TOKEN, {
      displayName: "天空の森",
      introduction: "紹介",
    });
    expect(fake.rpc).toHaveBeenCalledWith("producer_save_page", {
      p_display_name: "天空の森",
      p_introduction: "紹介",
    });
  });

  it("発送元の都道府県は、番号を渡す", async () => {
    const fake = fakeUserClient({ data: "saved", error: null });
    await saveShippingOrigin(fake.deps, ACCESS_TOKEN, 13);
    expect(fake.rpc).toHaveBeenCalledWith("producer_save_shipping_origin", {
      p_prefecture_code: 13,
    });
  });

  it.each([true, false])(
    "掛売り契約の有無は、%s を渡す",
    async (hasContract) => {
      const fake = fakeUserClient({ data: "saved", error: null });
      expect(
        await saveYamatoCreditContract(fake.deps, ACCESS_TOKEN, hasContract),
      ).toBe("saved");
      expect(fake.createUserClient).toHaveBeenCalledWith(ACCESS_TOKEN);
      expect(fake.rpc).toHaveBeenCalledWith(
        "producer_save_yamato_credit_contract",
        { p_has_contract: hasContract },
      );
    },
  );

  it.each(["invalid", "not_producer"] as const)(
    "データベースの関数の %s を、そのまま返す",
    async (status) => {
      const fake = fakeUserClient({ data: status, error: null });
      expect(await saveShippingOrigin(fake.deps, ACCESS_TOKEN, 13)).toBe(
        status,
      );
    },
  );

  it("知らない結果は、誤りとして投げる", async () => {
    const fake = fakeUserClient({ data: "unknown", error: null });
    await expect(
      saveShippingOrigin(fake.deps, ACCESS_TOKEN, 13),
    ).rejects.toThrow("公開の情報の保存の結果が正しくありません");
  });

  it("呼び出しの誤りは、4つの保存のどれでも、そのまま投げる", async () => {
    const error = new Error("db");
    const fake = fakeUserClient({ data: null, error });
    await expect(
      saveLegalNotice(fake.deps, ACCESS_TOKEN, {
        sellerType: "individual",
        sellerName: "山田 太郎",
        representativeName: null,
        postalCode: "1000001",
        prefectureCode: 13,
        addressLine: "千代田区千代田1-1",
        building: null,
        phone: "0311112222",
      }),
    ).rejects.toBe(error);
    await expect(
      savePage(fake.deps, ACCESS_TOKEN, {
        displayName: "x",
        introduction: null,
      }),
    ).rejects.toBe(error);
    await expect(saveShippingOrigin(fake.deps, ACCESS_TOKEN, 13)).rejects.toBe(
      error,
    );
    await expect(
      saveYamatoCreditContract(fake.deps, ACCESS_TOKEN, true),
    ).rejects.toBe(error);
  });
});

describe("ローカルの Supabase での公開の情報", () => {
  const db = createTestSupabase();
  const anon = createTestAnonClient();

  afterAll(async () => {
    await anon.removeAllChannels();
  });

  it("ログインしていない人は、役割が外れていない生産者の行を読め、役割が外れた生産者の行は読めない(FR-163)", async () => {
    const active = await createProducer(db);
    const removed = await createProducer(db, { removed: true });
    const { data, error } = await anon
      .from("producer_profiles")
      .select("producer_id")
      .in("producer_id", [active.producerId, removed.producerId]);
    expect(error).toBeNull();
    expect(data).toEqual([{ producer_id: active.producerId }]);
  });

  it("ログインしていない人は、掛売り契約の有無を読める(地域別の送料を求めるため)が、保存の関数は呼べない", async () => {
    const producer = await createProducer(db);
    const read = await anon
      .from("producer_profiles")
      .select("yamato_credit_contract")
      .eq("producer_id", producer.producerId)
      .single();
    expect(read.error).toBeNull();
    expect(read.data).toEqual({ yamato_credit_contract: null });
    const save = await anon.rpc("producer_save_yamato_credit_contract", {
      p_has_contract: false,
    });
    expect(save.data).toBeNull();
    expect(save.error).toMatchObject({ code: "42501" });
  });

  it("private のスキーマの関数は、データの口の RPC から呼べない", async () => {
    const producer = await createProducer(db);
    const { data, error } = await anon
      .schema("private")
      .rpc("producer_is_active", { p_producer_id: producer.producerId });
    expect(data).toBeNull();
    expect(error).toMatchObject({ code: "PGRST106" });
  });

  it("今の生産者の id を返す関数は、public のスキーマにない(RPC から呼べない)", async () => {
    const { data, error } = await anon.rpc("producer_current_producer_id");
    expect(data).toBeNull();
    expect(error).toMatchObject({ code: "PGRST202" });
  });

  it("今の管理者の id を返す関数は、public のスキーマにない(RPC から呼べない)", async () => {
    const { data, error } = await anon.rpc("account_current_admin_id");
    expect(data).toBeNull();
    expect(error).toMatchObject({ code: "PGRST202" });
  });
});
