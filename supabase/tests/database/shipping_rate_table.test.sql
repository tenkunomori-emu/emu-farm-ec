-- 運賃表と最初の運賃、管理者の運賃表の取り込み(Issue #341)の表と関数を確かめる。
-- 取り込みは、テストの中だけで行い、最後に取り消す(rollback)。運賃表は、ほかのテストと同じものを読むためである。
begin;
select plan(45);

-- 表と関数の権限(AUTH-039〜AUTH-041、TST-036)。
select ok(
  bool_and(
    has_table_privilege('anon', t, 'select')
    and has_table_privilege('authenticated', t, 'select')
    and not has_table_privilege('anon', t, 'insert, update, delete')
    and not has_table_privilege('authenticated', t, 'insert, update, delete')
    and not has_table_privilege('service_role', t, 'insert, update, delete')
  ),
  '運賃表の4つの表は、anon と authenticated が読めるだけで、どの立場も書き込めない(書き込みは関数で行う)'
)
from unnest(array[
  'public.shipping_rate_table',
  'public.shipping_rates',
  'public.shipping_intra_prefecture_rates',
  'public.shipping_cool_fees'
]::regclass[]) t;
select ok(
  bool_and(c.relrowsecurity),
  '運賃表の4つの表は、行ごとの決まりが有効である'
)
from pg_class c
where c.oid = any (array[
  'public.shipping_rate_table',
  'public.shipping_rates',
  'public.shipping_intra_prefecture_rates',
  'public.shipping_cool_fees'
]::regclass[]);
select ok(
  has_function_privilege('anon', 'public.product_shipping_rate_table()', 'execute')
  and has_function_privilege('authenticated', 'public.product_shipping_rate_table()', 'execute'),
  '運賃表を読む関数は、anon と authenticated が呼べる(FR-030)'
);
select ok(
  has_function_privilege('service_role', 'public.product_import_shipping_rate_table(uuid, uuid, date, jsonb, jsonb, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.product_import_shipping_rate_table(uuid, uuid, date, jsonb, jsonb, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.product_import_shipping_rate_table(uuid, uuid, date, jsonb, jsonb, jsonb)', 'execute')
  and not has_function_privilege('anon', 'private.product_lock_shipping_rate_table_admin(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.product_lock_shipping_rate_table_admin(uuid, uuid)', 'execute')
  and not has_function_privilege('service_role', 'private.product_lock_shipping_rate_table_admin(uuid, uuid)', 'execute'),
  '取り込みの関数は service_role だけが呼べ、中で使う関数は、データの口から呼べない'
);

-- 最初の運賃表(マイグレーションで入れた)。額が CSV と同じことは、src/modules/product/initial-shipping-rates.test.ts が確かめる。
select is(
  (select count(*)::int from public.shipping_rates),
  1152,
  '最初の運賃表に、発送元の地域、送り先の地域、サイズのすべての組み合わせ(1,152件)の運賃がある'
);
select is(
  (select array_agg(from_region order by from_region)::int[]
   from (select distinct from_region from public.shipping_intra_prefecture_rates) r),
  array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  '最初の運賃表の同一都道府県内運賃は、沖縄発(12)だけがない'
);
select is(
  (select count(*)::int from public.shipping_intra_prefecture_rates),
  88,
  '同一都道府県内運賃は、沖縄を除く11の発送元の地域の、8つのサイズである'
);
select is(
  (select array_agg(amount order by size) from public.shipping_cool_fees),
  array[275, 330, 440, 715],
  'クール宅急便の料金は、60、80、100、120サイズの4つである'
);
select is(
  (select amount from public.shipping_rates where from_region = 7 and to_region = 4 and size = 60),
  940,
  '中部発、関東あての60サイズの運賃は、940円である'
);
select is(
  (select count(*)::int from public.shipping_rate_table),
  1,
  '運賃表の行は、1件だけある'
);

-- 運賃表を読む関数は、ログインしていない人の立場で、全体を1つの値で返す(FR-030)。
set local role anon;
select is(
  (select jsonb_array_length(t -> 'rates') from public.product_shipping_rate_table() t),
  1152,
  'ログインしていない人の立場で、運賃1,152件を1つの値で読める'
);
select is(
  (select jsonb_array_length(t -> 'intra_prefecture_rates') || ',' || jsonb_array_length(t -> 'cool_fees')
   from public.product_shipping_rate_table() t),
  '88,4',
  '同一都道府県内運賃とクール宅急便の料金も、同じ値で読める'
);
select ok(
  (select t ? 'checked_on' and t ? 'imported_at' and not t ? 'imported_by_admin_id'
   from public.product_shipping_rate_table() t),
  '確かめた日と取り込んだ日時を返し、取り込んだ管理者は返さない'
);
select is(
  (select t -> 'rates' -> 0 from public.product_shipping_rate_table() t),
  '[1, 1, 60, 940]'::jsonb,
  '運賃は、発送元、送り先、サイズ、額の組で返す'
);
reset role;

-- 最初の運賃表は、どの組み合わせも「A 発 B あて」と「B 発 A あて」が同じ額で、発送元と送り先を取り違えても額が変わらない。
-- 中部発、関東あての80サイズだけを変えて、発送元と送り先の位置を確かめ、もとの額に戻す。
update public.shipping_rates set amount = 12345 where from_region = 7 and to_region = 4 and size = 80;
set local role anon;
select is(
  (select jsonb_agg(e order by e) from public.product_shipping_rate_table() t, jsonb_array_elements(t -> 'rates') e
   where e ->> 2 = '80' and (e ->> 0, e ->> 1) in (('7', '4'), ('4', '7'))),
  '[[4, 7, 80, 1230], [7, 4, 80, 12345]]'::jsonb,
  '運賃は、発送元と送り先を取り違えずに返す(中部発、関東あてだけを変えたとき)'
);
reset role;
update public.shipping_rates set amount = 1230 where from_region = 7 and to_region = 4 and size = 80;

-- 用意: オーナー O(ログインを終えた a1)、スタッフ S(ログインを終えた b1、ログインの途中 b3)、外したスタッフ R(c1)、会員 M(d1)、
-- 生産者 P(役割あり。2段階目を終えた 11)。
delete from public.login_sessions;
delete from public.producer_fee_rate_changes;
delete from public.producer_stripe_notices;
delete from public.sent_notifications;
delete from public.expiring_links;
delete from public.producer_profiles;
delete from public.producers;
delete from public.producer_invitations;
delete from public.member_addresses;
delete from public.members;
delete from public.second_factor_removals;
delete from public.admins;
delete from auth.sessions;
delete from auth.users;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.com'),
  ('00000000-0000-0000-0000-0000000000b1', 'staff@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'removed@example.com'),
  ('00000000-0000-0000-0000-0000000000d1', 'member@example.com'),
  ('00000000-0000-0000-0000-000000000011', 'producer@example.com');
insert into public.admins (id, auth_user_id, role, removed_at) values
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'owner', null),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', 'staff', null),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c1', 'staff', now());
insert into public.members (id, auth_user_id, terms_agreed_at, withdrawn_at) values
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d1', now(), null),
  ('00000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000011', now(), null);
insert into public.producer_invitations (id, email, invited_by_admin_id, accepted_at) values
  ('20000000-0000-0000-0000-000000000001', null, '00000000-0000-0000-0000-0000000000a2', now());
insert into public.producers (id, member_id, invitation_id, terms_agreed_at, removed_at) values
  ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000012',
   '20000000-0000-0000-0000-000000000001', now(), null);
insert into auth.sessions (id, user_id, aal) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'aal2'),
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', 'aal2'),
  ('10000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b1', 'aal1'),
  ('10000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1', 'aal2'),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', 'aal1'),
  ('10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011', 'aal2');
insert into public.login_sessions (session_id, auth_user_id, second_factor_verified_at) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', now()),
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', now()),
  ('10000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b1', null),
  ('10000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1', now()),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', null),
  ('10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011', now());

-- 取り込みに渡す値。今の運賃表から作り、確かめごとに一部を変える。
create temporary table import_input on commit drop as
select
  (select jsonb_agg(jsonb_build_object('from_region', from_region, 'to_region', to_region, 'size', size, 'amount', amount))
   from public.shipping_rates) as rates,
  (select jsonb_agg(jsonb_build_object('from_region', from_region, 'size', size, 'amount', amount))
   from public.shipping_intra_prefecture_rates) as intra,
  (select jsonb_agg(jsonb_build_object('size', size, 'amount', amount))
   from public.shipping_cool_fees) as cool;

-- スタッフ S のログインの状態で取り込む。
create function pg_temp.import_by_staff(p_rates jsonb, p_intra jsonb, p_cool jsonb, p_checked_on date default current_date - 1)
returns text
language sql
as $$
  select public.product_import_shipping_rate_table(
    '10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1',
    p_checked_on, p_rates, p_intra, p_cool);
$$;

-- 運賃の1件の額を変えた値を返す。
create function pg_temp.with_amount(p_rates jsonb, p_from int, p_to int, p_size int, p_amount jsonb)
returns jsonb
language sql
as $$
  select jsonb_agg(
    case when (e ->> 'from_region')::int = p_from and (e ->> 'to_region')::int = p_to and (e ->> 'size')::int = p_size
      then jsonb_set(e, '{amount}', p_amount)
      else e end)
  from jsonb_array_elements(p_rates) e;
$$;

-- 取り込めるのは、ログインを終えた、外されていない管理者(オーナーとスタッフ)だけである(FR-029、AUTH-039)。
select is(
  public.product_import_shipping_rate_table('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1',
    current_date - 1, (select rates from import_input), (select intra from import_input), (select cool from import_input)),
  'rejected',
  '会員の画面からは、取り込めない'
);
select is(
  public.product_import_shipping_rate_table('10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011',
    current_date - 1, (select rates from import_input), (select intra from import_input), (select cool from import_input)),
  'rejected',
  '2段階目を終えた生産者は、取り込めない(管理者でないため)'
);
select is(
  public.product_import_shipping_rate_table('10000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b1',
    current_date - 1, (select rates from import_input), (select intra from import_input), (select cool from import_input)),
  'rejected',
  'ログインの途中のスタッフの画面からは、取り込めない'
);
select is(
  public.product_import_shipping_rate_table('10000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1',
    current_date - 1, (select rates from import_input), (select intra from import_input), (select cool from import_input)),
  'rejected',
  '外したスタッフは、取り込めない'
);
select is(
  public.product_import_shipping_rate_table('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000d1',
    current_date - 1, (select rates from import_input), (select intra from import_input), (select cool from import_input)),
  'rejected',
  'ほかの人のログインの状態の id では、取り込めない'
);

-- 決まりに合わない値は、何も変えない(FR-029 の「形が合わないファイルと、額が欠けたファイルは取り込まない」)。
select is(
  pg_temp.import_by_staff(
    (select jsonb_agg(e) from import_input, jsonb_array_elements(rates) e
     where not ((e ->> 'from_region')::int = 7 and (e ->> 'to_region')::int = 4 and (e ->> 'size')::int = 60)),
    (select intra from import_input), (select cool from import_input)),
  'invalid',
  '運賃が1件欠けているときは、取り込まない'
);
select is(
  pg_temp.import_by_staff(
    (select rates || jsonb_build_array(rates -> 0) from import_input),
    (select intra from import_input), (select cool from import_input)),
  'invalid',
  '同じ組み合わせの運賃が2件あるときは、取り込まない'
);
select is(
  pg_temp.import_by_staff(
    (select pg_temp.with_amount(rates, 7, 4, 60, '0') from import_input),
    (select intra from import_input), (select cool from import_input)),
  'invalid',
  '運賃が0円のときは、取り込まない'
);
select is(
  pg_temp.import_by_staff(
    (select pg_temp.with_amount(rates, 7, 4, 60, '100000') from import_input),
    (select intra from import_input), (select cool from import_input)),
  'invalid',
  '運賃が100,000円以上のときは、取り込まない'
);
select is(
  pg_temp.import_by_staff(
    (select pg_temp.with_amount(rates, 7, 4, 60, '940.5') from import_input),
    (select intra from import_input), (select cool from import_input)),
  'invalid',
  '運賃が整数でないときは、取り込まない'
);
select is(
  pg_temp.import_by_staff(
    (select rates - 0 || jsonb_build_array(jsonb_build_object('from_region', 13, 'to_region', 1, 'size', 60, 'amount', 940))
     from import_input),
    (select intra from import_input), (select cool from import_input)),
  'invalid',
  '分からない地域の運賃があるときは、取り込まない'
);
select is(
  pg_temp.import_by_staff(
    (select rates from import_input),
    (select jsonb_agg(e) from import_input, jsonb_array_elements(intra) e
     where not ((e ->> 'from_region')::int = 7 and (e ->> 'size')::int = 200)),
    (select cool from import_input)),
  'invalid',
  '発送元の地域の同一都道府県内運賃が、一部のサイズだけのときは、取り込まない'
);
select is(
  pg_temp.import_by_staff(
    (select rates from import_input), (select intra from import_input), (select cool - 0 from import_input)),
  'invalid',
  'クール宅急便の料金が欠けているときは、取り込まない'
);
select is(
  pg_temp.import_by_staff(
    (select rates from import_input), (select intra from import_input),
    (select cool - 0 || jsonb_build_array(jsonb_build_object('size', 140, 'amount', 1000)) from import_input)),
  'invalid',
  'クール宅急便の料金に、120サイズより大きいサイズがあるときは、取り込まない'
);
select is(
  pg_temp.import_by_staff('{}'::jsonb, (select intra from import_input), (select cool from import_input)),
  'invalid',
  '運賃が並びでないときは、取り込まない'
);
select is(
  pg_temp.import_by_staff(
    (select rates - 0 || '[1]'::jsonb from import_input), (select intra from import_input), (select cool from import_input)),
  'invalid',
  '運賃の並びに、組でない値があるときは、取り込まない'
);
select is(
  pg_temp.import_by_staff(
    (select rates from import_input), (select intra from import_input), (select cool from import_input), current_date + 2),
  'invalid',
  '確かめた日が、日本の今日より後のときは、取り込まない'
);
select is(
  pg_temp.import_by_staff(
    (select rates from import_input), (select intra from import_input), (select cool from import_input), null),
  'invalid',
  '確かめた日がないときは、取り込まない'
);
select ok(
  (select count(*) = 1152 from public.shipping_rates)
  and (select amount = 940 from public.shipping_rates where from_region = 7 and to_region = 4 and size = 60)
  and (select count(*) = 88 from public.shipping_intra_prefecture_rates)
  and (select count(*) = 4 from public.shipping_cool_fees)
  and (select imported_by_admin_id is distinct from '00000000-0000-0000-0000-0000000000b2' from public.shipping_rate_table),
  '取り込めなかったときは、運賃表は変わらない'
);

-- 取り込むと、運賃表をまとめて置き換え、確かめた日、取り込んだ管理者と日時を記録する(FR-029)。
select is(
  pg_temp.import_by_staff(
    (select pg_temp.with_amount(rates, 7, 4, 60, '960') from import_input),
    (select intra from import_input), (select cool from import_input), current_date - 3),
  'imported',
  'スタッフは、運賃表を取り込める(FR-029)'
);
select is(
  (select amount from public.shipping_rates where from_region = 7 and to_region = 4 and size = 60),
  960,
  '取り込んだ額に置き換わる'
);
select is(
  (select count(*)::int from public.shipping_rates),
  1152,
  '取り込んだあとも、運賃は1,152件である'
);
select is(
  (select checked_on from public.shipping_rate_table),
  current_date - 3,
  '確かめた日を記録する'
);
select is(
  (select imported_by_admin_id from public.shipping_rate_table),
  '00000000-0000-0000-0000-0000000000b2'::uuid,
  '取り込んだ管理者を記録する'
);
select ok(
  (select imported_at = now() from public.shipping_rate_table),
  '取り込んだ日時を記録する'
);
select is(
  public.product_import_shipping_rate_table('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    current_date,
    (select rates from import_input),
    (select intra from import_input)
      || (select jsonb_agg(jsonb_build_object('from_region', 12, 'size', s, 'amount', 1000))
          from unnest(array[60, 80, 100, 120, 140, 160, 180, 200]) s),
    (select cool from import_input)),
  'imported',
  'オーナーも取り込め、沖縄発の同一都道府県内運賃を足せる'
);
select is(
  (select count(*)::int from public.shipping_intra_prefecture_rates where from_region = 12),
  8,
  '足した沖縄発の同一都道府県内運賃がある'
);
select is(
  pg_temp.import_by_staff(
    (select rates from import_input),
    (select jsonb_agg(e) from import_input, jsonb_array_elements(intra) e where (e ->> 'from_region')::int <> 1),
    (select cool from import_input)),
  'imported',
  '発送元の地域の同一都道府県内運賃を、8つのサイズともなくせる'
);
select ok(
  not exists (select 1 from public.shipping_intra_prefecture_rates where from_region in (1, 12))
  and (select count(*) = 80 from public.shipping_intra_prefecture_rates),
  '前の運賃表の行は残らない(北海道発と沖縄発の同一都道府県内運賃がない)'
);
select is(
  (select amount from public.shipping_rates where from_region = 7 and to_region = 4 and size = 60),
  940,
  '前に取り込んだ額も、新しい中身に置き換わる'
);

select * from finish();
rollback;
