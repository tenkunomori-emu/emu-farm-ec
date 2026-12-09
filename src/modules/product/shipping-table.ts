import type { SupabaseClient } from "@supabase/supabase-js";

import { PREFECTURES } from "@/lib/japanese-address";
import type { Database } from "@/lib/supabase/database.types";
import type { SignedInAccount } from "@/modules/account";

// 運賃表(ENT-010、ENT-011、ENT-034)。管理者が登録し、更新する(SCR-050。FR-029)。作りの決定は、Issue #335 にある。
// 運賃表は、だれでも読める(FR-030)。読み取りは、ログインしていない人の立場で、データベースを呼ぶ(AUTH-040)。
// 書き込みは、管理者の操作のため、Next.js のアプリが、管理者のログインの状態を確かめてから、管理用の鍵で書き込みの関数を呼ぶ
// (AUTH-041 の (2))。書き込みの関数も、この画面のログインの状態が管理者かを、もう一度確かめる(SYS-018)。
// 送料がない組み合わせの送り先と、どの地域にも入っていない都道府県の送り先への注文は、受け付けない(FR-283)。

type Db = SupabaseClient<Database>;

export type ShippingTableReadDeps = {
  createPublicClient: () => Db;
};

export type ShippingTableWriteDeps = {
  db: Db;
  getSignedInAccount: (accessToken: string) => Promise<SignedInAccount | null>;
};

// 地域(ENT-010)。prefectureCodes は、この地域に入っている都道府県の番号(JIS X 0401)である。
export type ShippingZone = {
  id: string;
  name: string;
  sortOrder: number;
  prefectureCodes: number[];
};

// 配送方法(ENT-034)。
export type ShippingMethod = {
  id: string;
  name: string;
  sortOrder: number;
};

// 送料(ENT-011)。amount は、税込みの額(円)である。
export type ShippingRate = {
  shippingMethodId: string;
  fromZoneId: string;
  toZoneId: string;
  amount: number;
};

// 運賃表の全体。zones と methods は、並び順、名前の順に並べる。
// unassignedPrefectureCodes は、どの地域にも入っていない都道府県の番号である(その送り先には送れない。FR-283)。
// revision は、読んだときの運賃表の版である。管理の画面は、この値をフォームで送り、書き込みの関数は、
// 今の版と違うときは保存しない(ほかの管理者があとから保存した値を、古い画面の値で消さないため)。
export type ShippingTable = {
  revision: string;
  zones: ShippingZone[];
  methods: ShippingMethod[];
  rates: ShippingRate[];
  unassignedPrefectureCodes: number[];
};

export const SHIPPING_NAME_MAX_LENGTH = 30;
export const SHIPPING_SORT_ORDER_MAX = 999;
export const SHIPPING_RATE_MAX = 99999;

// 1回の読み取りで求める行の数。データの口が1回で返す行の数の上限(supabase/config.toml の max_rows)と同じにする。
// 上限が違っても、読んだ行の数から続きを読むため、正しく読める。
const RATES_PAGE_SIZE = 1000;

// 運賃表を読む。
// 版を、ほかの表より先に読む。読んでいる間に運賃表が変わったときは、古い版を持つことになり、その画面からの保存は断られる。
export async function getShippingTable(
  deps: ShippingTableReadDeps,
): Promise<ShippingTable> {
  const db = deps.createPublicClient();
  // 版の行がないときは、0 として扱う(書き込みの関数と同じ)。
  const revision = await db
    .from("shipping_table_revision")
    .select("revision")
    .maybeSingle();
  if (revision.error) {
    throw revision.error;
  }
  const [zones, prefectures, methods, rateRows] = await Promise.all([
    db.from("shipping_zones").select("id, name, sort_order"),
    db.from("shipping_zone_prefectures").select("prefecture_code, zone_id"),
    db.from("shipping_methods").select("id, name, sort_order"),
    readAllRates(db),
  ]);
  if (zones.error) {
    throw zones.error;
  }
  if (prefectures.error) {
    throw prefectures.error;
  }
  if (methods.error) {
    throw methods.error;
  }

  const assigned = new Set(prefectures.data.map((row) => row.prefecture_code));
  return {
    revision: String(revision.data?.revision ?? 0),
    zones: zones.data
      .map((zone) => ({
        id: zone.id,
        name: zone.name,
        sortOrder: zone.sort_order,
        prefectureCodes: prefectures.data
          .filter((row) => row.zone_id === zone.id)
          .map((row) => row.prefecture_code)
          .sort((a, b) => a - b),
      }))
      .sort(bySortOrder),
    methods: methods.data
      .map((method) => ({
        id: method.id,
        name: method.name,
        sortOrder: method.sort_order,
      }))
      .sort(bySortOrder),
    rates: rateRows.map((rate) => ({
      shippingMethodId: rate.shipping_method_id,
      fromZoneId: rate.from_zone_id,
      toZoneId: rate.to_zone_id,
      amount: rate.amount,
    })),
    unassignedPrefectureCodes: PREFECTURES.map((_, index) => index + 1).filter(
      (code) => !assigned.has(code),
    ),
  };
}

type RateRow = Database["public"]["Tables"]["shipping_rates"]["Row"];

// 送料を、すべて読む。送料の行は、配送方法の数に、地域の数の2乗をかけた数になり、データの口が1回で返す行の数の上限
// (max_rows)を超えることがある。上限で切れた表を返すと、管理の画面で空欄になった組み合わせが、保存で消える。
// 決まった順に並べ、行の数を確かめながら、最後まで読む。読んだ数が、データベースが答えた数に足りないときは、誤りにする。
async function readAllRates(db: Db): Promise<RateRow[]> {
  const rows: RateRow[] = [];
  for (;;) {
    const page = await db
      .from("shipping_rates")
      .select("shipping_method_id, from_zone_id, to_zone_id, amount", {
        count: "exact",
      })
      .order("shipping_method_id")
      .order("from_zone_id")
      .order("to_zone_id")
      .range(rows.length, rows.length + RATES_PAGE_SIZE - 1);
    if (page.error) {
      throw page.error;
    }
    rows.push(...page.data);
    const total = page.count;
    if (total === null) {
      throw new Error("送料の行の数を読めませんでした");
    }
    if (rows.length >= total) {
      return rows;
    }
    if (page.data.length === 0) {
      throw new Error(
        `送料を最後まで読めませんでした(${rows.length} / ${total} 行)`,
      );
    }
  }
}

function bySortOrder(
  a: { name: string; sortOrder: number },
  b: { name: string; sortOrder: number },
): number {
  return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "ja");
}

// 地域と配送方法を保存した結果。
// saved: 保存した。invalid: 名前(1〜30文字)か並び順(0〜999の整数)が決まりに合わない。
// duplicate: 同じ名前のものがある。not_found: 記録にない。
// stale: 画面を読み込んだあとに、ほかの画面で運賃表が変わったため、保存しなかった。
// not_admin: この画面が、ログインを終えた管理者でない(ほかの画面でログインが終わった、スタッフを外された)。
export type SaveShippingItemResult = {
  status:
    "saved" | "invalid" | "duplicate" | "not_found" | "stale" | "not_admin";
};

// 地域と配送方法を消した結果。
// deleted: 消した。in_use: 使われているため、消さなかった(都道府県が入っている地域、送料が入っている配送方法)。
export type DeleteShippingItemResult = {
  status: "deleted" | "in_use" | "not_found" | "stale" | "not_admin";
};

// まとめて置き換えた結果。invalid: 渡した値が決まりに合わないため、何も変えなかった。
export type ReplaceShippingResult = {
  status: "saved" | "invalid" | "not_found" | "stale" | "not_admin";
};

// 名前と並び順の入力。画面に入れられた文字のまま受け取る。id が null のときは、新しく足す。
export type ShippingItemInput = {
  id: string | null;
  name: string;
  sortOrder: string;
};

// 地域を足す、または、名前と並び順を変える。
export async function saveShippingZone(
  deps: ShippingTableWriteDeps,
  accessToken: string,
  revision: string,
  input: ShippingItemInput,
): Promise<SaveShippingItemResult> {
  const account = await signedInAdmin(deps, accessToken);
  if (!account) {
    return { status: "not_admin" };
  }
  const version = parseRevision(revision);
  if (version === null) {
    return { status: "stale" };
  }
  const item = parseItem(input);
  if (item === "invalid") {
    return { status: "invalid" };
  }
  if (item === "not_found") {
    return { status: "not_found" };
  }
  const { data, error } = await deps.db.rpc("product_save_shipping_zone", {
    ...sessionArgs(account, version),
    // データベースの型を作る仕組みは、引数を null にならない型にする。null は、新しく足すことを表す。
    p_zone_id: item.id as string,
    p_name: item.name,
    p_sort_order: item.sortOrder,
  });
  if (error) {
    throw error;
  }
  return { status: saveStatus(data) };
}

// 配送方法を足す、または、名前と並び順を変える。
export async function saveShippingMethod(
  deps: ShippingTableWriteDeps,
  accessToken: string,
  revision: string,
  input: ShippingItemInput,
): Promise<SaveShippingItemResult> {
  const account = await signedInAdmin(deps, accessToken);
  if (!account) {
    return { status: "not_admin" };
  }
  const version = parseRevision(revision);
  if (version === null) {
    return { status: "stale" };
  }
  const item = parseItem(input);
  if (item === "invalid") {
    return { status: "invalid" };
  }
  if (item === "not_found") {
    return { status: "not_found" };
  }
  const { data, error } = await deps.db.rpc("product_save_shipping_method", {
    ...sessionArgs(account, version),
    p_shipping_method_id: item.id as string,
    p_name: item.name,
    p_sort_order: item.sortOrder,
  });
  if (error) {
    throw error;
  }
  return { status: saveStatus(data) };
}

// 地域を消す。都道府県が入っている地域は、消さない。消した地域の送料は、一緒に消える。
export async function deleteShippingZone(
  deps: ShippingTableWriteDeps,
  accessToken: string,
  revision: string,
  zoneId: string,
): Promise<DeleteShippingItemResult> {
  const account = await signedInAdmin(deps, accessToken);
  if (!account) {
    return { status: "not_admin" };
  }
  const version = parseRevision(revision);
  if (version === null) {
    return { status: "stale" };
  }
  if (!UUID_PATTERN.test(zoneId)) {
    return { status: "not_found" };
  }
  const { data, error } = await deps.db.rpc("product_delete_shipping_zone", {
    ...sessionArgs(account, version),
    p_zone_id: zoneId,
  });
  if (error) {
    throw error;
  }
  return { status: deleteStatus(data) };
}

// 配送方法を消す。送料が入っている配送方法は、消さない。
export async function deleteShippingMethod(
  deps: ShippingTableWriteDeps,
  accessToken: string,
  revision: string,
  shippingMethodId: string,
): Promise<DeleteShippingItemResult> {
  const account = await signedInAdmin(deps, accessToken);
  if (!account) {
    return { status: "not_admin" };
  }
  const version = parseRevision(revision);
  if (version === null) {
    return { status: "stale" };
  }
  if (!UUID_PATTERN.test(shippingMethodId)) {
    return { status: "not_found" };
  }
  const { data, error } = await deps.db.rpc("product_delete_shipping_method", {
    ...sessionArgs(account, version),
    p_shipping_method_id: shippingMethodId,
  });
  if (error) {
    throw error;
  }
  return { status: deleteStatus(data) };
}

// 都道府県が入る地域を、まとめて置き換える。assignments は、都道府県の番号と、画面で選ばれた地域の id である。
// 地域の id が空の都道府県は、どの地域にも入れない(その送り先には送れない。FR-283)。
export async function replaceShippingZonePrefectures(
  deps: ShippingTableWriteDeps,
  accessToken: string,
  revision: string,
  assignments: { prefectureCode: number; zoneId: string }[],
): Promise<ReplaceShippingResult> {
  const account = await signedInAdmin(deps, accessToken);
  if (!account) {
    return { status: "not_admin" };
  }
  const version = parseRevision(revision);
  if (version === null) {
    return { status: "stale" };
  }
  const chosen = assignments.filter((assignment) => assignment.zoneId !== "");
  const codes = new Set(chosen.map((assignment) => assignment.prefectureCode));
  if (
    codes.size !== chosen.length ||
    chosen.some(
      (assignment) =>
        !Number.isInteger(assignment.prefectureCode) ||
        assignment.prefectureCode < 1 ||
        assignment.prefectureCode > PREFECTURES.length ||
        !UUID_PATTERN.test(assignment.zoneId),
    )
  ) {
    return { status: "invalid" };
  }
  const { data, error } = await deps.db.rpc(
    "product_replace_shipping_zone_prefectures",
    {
      ...sessionArgs(account, version),
      p_assignments: chosen.map((assignment) => ({
        prefecture_code: assignment.prefectureCode,
        zone_id: assignment.zoneId,
      })),
    },
  );
  if (error) {
    throw error;
  }
  return { status: replaceStatus(data) };
}

// 1つの配送方法の送料を、まとめて置き換える。entries は、発送元と送り先の地域の id と、画面に入れられた額の文字である。
// 額が空の組み合わせは、行を持たない(その組み合わせには送れない。FR-283)。
// 額は、0〜99,999の整数だけを受け付ける。1つでも決まりに合わないときは、何も変えない。
export async function replaceShippingRates(
  deps: ShippingTableWriteDeps,
  accessToken: string,
  revision: string,
  shippingMethodId: string,
  entries: { fromZoneId: string; toZoneId: string; amount: string }[],
): Promise<ReplaceShippingResult> {
  const account = await signedInAdmin(deps, accessToken);
  if (!account) {
    return { status: "not_admin" };
  }
  const version = parseRevision(revision);
  if (version === null) {
    return { status: "stale" };
  }
  if (!UUID_PATTERN.test(shippingMethodId)) {
    return { status: "not_found" };
  }
  const rates: { from_zone_id: string; to_zone_id: string; amount: number }[] =
    [];
  const pairs = new Set<string>();
  for (const entry of entries) {
    const amountInput = entry.amount.trim();
    if (amountInput === "") {
      continue;
    }
    const amount = parseAmount(amountInput);
    const pair = `${entry.fromZoneId}>${entry.toZoneId}`;
    if (
      amount === null ||
      !UUID_PATTERN.test(entry.fromZoneId) ||
      !UUID_PATTERN.test(entry.toZoneId) ||
      pairs.has(pair)
    ) {
      return { status: "invalid" };
    }
    pairs.add(pair);
    rates.push({
      from_zone_id: entry.fromZoneId,
      to_zone_id: entry.toZoneId,
      amount,
    });
  }
  const { data, error } = await deps.db.rpc("product_replace_shipping_rates", {
    ...sessionArgs(account, version),
    p_shipping_method_id: shippingMethodId,
    p_rates: rates,
  });
  if (error) {
    throw error;
  }
  return { status: replaceStatus(data) };
}

// 求めのたびに、この画面が、ログインを終えた管理者かを確かめる(AUTH-030)。
async function signedInAdmin(
  deps: ShippingTableWriteDeps,
  accessToken: string,
): Promise<SignedInAccount | null> {
  const account = await deps.getSignedInAccount(accessToken);
  return account?.accountKind === "admin" ? account : null;
}

function sessionArgs(account: SignedInAccount, revision: number) {
  return {
    p_session_id: account.sessionId,
    p_auth_user_id: account.authUserId,
    p_revision: revision,
  };
}

// フォームが送った版を、数に直す。形が違うときは、null を返す(古い画面と同じに扱い、保存しない)。
function parseRevision(value: string): number | null {
  if (!/^[0-9]{1,15}$/.test(value)) {
    return null;
  }
  return Number(value);
}

// 名前と並び順を確かめる。名前は、前後の空白を除き、1〜30文字。並び順は、0〜999の整数。
function parseItem(
  input: ShippingItemInput,
):
  | { id: string | null; name: string; sortOrder: number }
  | "invalid"
  | "not_found" {
  if (input.id !== null && !UUID_PATTERN.test(input.id)) {
    return "not_found";
  }
  const name = input.name.trim();
  const sortOrderInput = input.sortOrder.trim();
  // 文字の数は、データベースの char_length と同じく、コードポイントで数える。
  const length = [...name].length;
  if (
    length < 1 ||
    length > SHIPPING_NAME_MAX_LENGTH ||
    !/^[0-9]{1,3}$/.test(sortOrderInput)
  ) {
    return "invalid";
  }
  return { id: input.id, name, sortOrder: Number(sortOrderInput) };
}

// 額の文字を、0〜99,999の整数に直す。決まりに合わないときは、null を返す。
function parseAmount(value: string): number | null {
  if (!/^[0-9]{1,5}$/.test(value)) {
    return null;
  }
  return Number(value);
}

function saveStatus(data: string): SaveShippingItemResult["status"] {
  switch (data) {
    case "saved":
    case "invalid":
    case "duplicate":
    case "not_found":
    case "stale":
      return data;
    case "rejected":
      return "not_admin";
    default:
      throw new Error(`運賃表を保存した結果が分かりません: ${data}`);
  }
}

function deleteStatus(data: string): DeleteShippingItemResult["status"] {
  switch (data) {
    case "deleted":
    case "in_use":
    case "not_found":
    case "stale":
      return data;
    case "rejected":
      return "not_admin";
    default:
      throw new Error(`運賃表から消した結果が分かりません: ${data}`);
  }
}

function replaceStatus(data: string): ReplaceShippingResult["status"] {
  switch (data) {
    case "saved":
    case "invalid":
    case "not_found":
    case "stale":
      return data;
    case "rejected":
      return "not_admin";
    default:
      throw new Error(`運賃表を置き換えた結果が分かりません: ${data}`);
  }
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
