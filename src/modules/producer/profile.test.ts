import { afterAll, describe, expect, it, vi } from "vitest";

import { createProducer } from "../../../tests/support/producer-fixtures";
import {
  createTestAnonClient,
  createTestSupabase,
} from "../../../tests/support/supabase";
import {
  getProducerProfile,
  type LegalNoticeInput,
  type ProducerProfileDeps,
  saveLegalNotice,
  savePage,
  saveShippingOrigin,
  validateLegalNotice,
  validatePage,
  validateShippingOrigin,
} from "./profile";

// 生産者の公開の情報(Issue #326。FR-012、FR-014、FR-028)。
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
  address: "〒100-0001 東京都千代田区千代田1-1",
  phone: "03-1111-2222",
  deliveryDays: "7",
};

describe("validateLegalNotice", () => {
  it("個人の表記を、前後の空白とハイフンを外した形にする", () => {
    expect(validateLegalNotice(validLegalNotice)).toEqual({
      ok: true,
      value: {
        sellerType: "individual",
        sellerName: "山田 太郎",
        representativeName: null,
        address: "〒100-0001 東京都千代田区千代田1-1",
        phone: "0311112222",
        deliveryDays: 7,
      },
    });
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

  it("必要な項目が空のときは、項目ごとに required を返す", () => {
    expect(
      validateLegalNotice({
        sellerType: "",
        sellerName: " ",
        representativeName: "",
        address: "",
        phone: "",
        deliveryDays: "",
      }),
    ).toEqual({
      ok: false,
      errors: {
        sellerType: "required",
        sellerName: "required",
        address: "required",
        phone: "required",
        deliveryDays: "required",
      },
    });
  });

  it("個人か法人かのほかの値は断る", () => {
    expect(
      validateLegalNotice({ ...validLegalNotice, sellerType: "other" }),
    ).toEqual({ ok: false, errors: { sellerType: "seller_type_invalid" } });
  });

  it("長すぎる氏名(名称)、代表者の氏名、住所は断る", () => {
    expect(
      validateLegalNotice({
        ...validLegalNotice,
        sellerType: "corporation",
        sellerName: "あ".repeat(101),
        representativeName: "あ".repeat(51),
        address: "あ".repeat(201),
      }),
    ).toEqual({
      ok: false,
      errors: {
        sellerName: "too_long",
        representativeName: "too_long",
        address: "too_long",
      },
    });
  });

  it("上限の長さちょうどの氏名(名称)、代表者の氏名、住所は受け付ける", () => {
    const result = validateLegalNotice({
      ...validLegalNotice,
      sellerType: "corporation",
      sellerName: "あ".repeat(100),
      representativeName: "あ".repeat(50),
      address: "あ".repeat(200),
    });
    expect(result.ok).toBe(true);
  });

  it("サロゲートペアの文字は1文字と数え、上限の長さちょうどなら受け付ける(データベースの char_length と同じ)", () => {
    const result = validateLegalNotice({
      ...validLegalNotice,
      sellerName: "𠮷".repeat(100),
    });
    expect(result.ok).toBe(true);
    expect(
      validatePage({ displayName: "𠮷".repeat(50), introduction: "" }).ok,
    ).toBe(true);
    expect(
      validatePage({ displayName: "", introduction: "𠮷".repeat(2000) }).ok,
    ).toBe(true);
  });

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

  it.each(["1", "30", "７"])("引渡時期 %s 日は受け付ける", (deliveryDays) => {
    expect(validateLegalNotice({ ...validLegalNotice, deliveryDays }).ok).toBe(
      true,
    );
  });

  it.each(["0", "31", "1.5", "-1", "七"])(
    "引渡時期 %s は断る(1〜30日の整数だけ。FR-027)",
    (deliveryDays) => {
      expect(
        validateLegalNotice({ ...validLegalNotice, deliveryDays }),
      ).toEqual({
        ok: false,
        errors: { deliveryDays: "delivery_days_invalid" },
      });
    },
  );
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
    address: "東京都",
    phone: "0311112222",
    delivery_days: 7,
    shipping_prefecture_code: 13,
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
        address: "東京都",
        phone: "0311112222",
        deliveryDays: 7,
      },
      shippingPrefectureCode: 13,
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
        address: null,
        phone: null,
        delivery_days: null,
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

describe("公開の情報の保存", () => {
  it("表記は、その人のアクセストークンで書き込みの関数を呼ぶ。個人のときは、代表者の氏名を渡さない", async () => {
    const fake = fakeUserClient({ data: "saved", error: null });
    expect(
      await saveLegalNotice(fake.deps, ACCESS_TOKEN, {
        sellerType: "individual",
        sellerName: "山田 太郎",
        representativeName: null,
        address: "東京都",
        phone: "0311112222",
        deliveryDays: 7,
      }),
    ).toBe("saved");
    expect(fake.createUserClient).toHaveBeenCalledWith(ACCESS_TOKEN);
    expect(fake.rpc).toHaveBeenCalledWith("producer_save_legal_notice", {
      p_seller_type: "individual",
      p_seller_name: "山田 太郎",
      p_address: "東京都",
      p_phone: "0311112222",
      p_delivery_days: 7,
    });
  });

  it("法人の表記は、代表者または責任者の氏名を渡す", async () => {
    const fake = fakeUserClient({ data: "saved", error: null });
    await saveLegalNotice(fake.deps, ACCESS_TOKEN, {
      sellerType: "corporation",
      sellerName: "株式会社 天空",
      representativeName: "山田 花子",
      address: "東京都",
      phone: "0311112222",
      deliveryDays: 7,
    });
    expect(fake.rpc).toHaveBeenCalledWith(
      "producer_save_legal_notice",
      expect.objectContaining({ p_representative_name: "山田 花子" }),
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

  it("呼び出しの誤りは、3つの保存のどれでも、そのまま投げる", async () => {
    const error = new Error("db");
    const fake = fakeUserClient({ data: null, error });
    await expect(
      saveLegalNotice(fake.deps, ACCESS_TOKEN, {
        sellerType: "individual",
        sellerName: "山田 太郎",
        representativeName: null,
        address: "東京都",
        phone: "0311112222",
        deliveryDays: 7,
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
