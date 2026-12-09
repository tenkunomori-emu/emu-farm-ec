-- 運賃表の管理(Issue #335)の表と関数を確かめる(FR-029、FR-283)。
-- ログインしている人の求めは、立場を authenticated にし、アクセストークンの中身(request.jwt.claims)を置いて確かめる。
begin;
select plan(98);

-- 表と関数の権限(AUTH-039〜AUTH-041、TST-036)。
select ok(
  bool_and(
    has_table_privilege('anon', t, 'select')
    and has_table_privilege('authenticated', t, 'select')
    and not has_table_privilege('anon', t, 'insert, update, delete, truncate')
    and not has_table_privilege('authenticated', t, 'insert, update, delete, truncate')
    and not has_table_privilege('service_role', t, 'insert, update, delete, truncate')
  ),
  '運賃表の4つの表と版の表は、だれでも読め、どの立場も直接は書けない'
)
from unnest(array[
  'public.shipping_zones',
  'public.shipping_zone_prefectures',
  'public.shipping_box_sizes',
  'public.shipping_rates',
  'public.shipping_table_revision'
]::regclass[]) t;
select ok(
  bool_and(
    has_function_privilege('service_role', f, 'execute')
    and not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('authenticated', f, 'execute')
  ),
  '運賃表の書き込みの関数は、service_role だけが呼べる'
)
from unnest(array[
  'public.product_save_shipping_zone(uuid, uuid, uuid, text, smallint, bigint)',
  'public.product_delete_shipping_zone(uuid, uuid, uuid, bigint)',
  'public.product_replace_shipping_zone_prefectures(uuid, uuid, jsonb, bigint)',
  'public.product_save_shipping_box_size(uuid, uuid, uuid, text, smallint, bigint)',
  'public.product_delete_shipping_box_size(uuid, uuid, uuid, bigint)',
  'public.product_replace_shipping_rates(uuid, uuid, uuid, jsonb, bigint)'
]::regprocedure[]) f;
select ok(
  not has_function_privilege('anon', 'private.product_lock_shipping_table_admin(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.product_lock_shipping_table_admin(uuid, uuid)', 'execute')
  and not has_function_privilege('service_role', 'private.product_lock_shipping_table_admin(uuid, uuid)', 'execute'),
  '管理者かを確かめる関数は、どの立場からも呼べない(書き込みの関数の中で使う)'
);
select ok(
  bool_and(
    not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('authenticated', f, 'execute')
    and not has_function_privilege('service_role', f, 'execute')
  ),
  '書き込みを始める関数と、版を増やす関数は、どの立場からも呼べない'
)
from unnest(array[
  'private.product_begin_shipping_table_write(uuid, uuid, bigint)',
  'private.product_bump_shipping_table_revision()'
]::regprocedure[]) f;

-- 用意: オーナー O(ログインを終えた a1、ログインの途中 a2)、スタッフ S(ログインを終えた b1)、
-- 外したスタッフ R(c1)、会員 M(d1)、生産者 P1(役割あり。2段階目を終えた 11)、生産者 P2(役割が外れ、会員は退会した)。
delete from public.shipping_rates;
delete from public.shipping_zone_prefectures;
delete from public.shipping_box_sizes;
delete from public.shipping_zones;
delete from public.login_sessions;
delete from public.producer_fee_rate_changes;
delete from public.producer_stripe_notices;
delete from public.sent_notifications;
delete from public.expiring_links;
delete from public.producers;
delete from public.producer_invitations;
delete from public.members;
delete from public.admins;
delete from auth.sessions;
delete from auth.users;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.com'),
  ('00000000-0000-0000-0000-0000000000b1', 'staff@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'removed@example.com'),
  ('00000000-0000-0000-0000-0000000000d1', 'member@example.com'),
  ('00000000-0000-0000-0000-000000000011', 'p1@example.com');
insert into public.admins (id, auth_user_id, role, removed_at) values
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'owner', null),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', 'staff', null),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c1', 'staff', now());
insert into public.members (id, auth_user_id, terms_agreed_at, withdrawn_at) values
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d1', now(), null),
  ('00000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000011', now(), null),
  ('00000000-0000-0000-0000-000000000022', null, now(), now());
insert into public.producer_invitations (id, email, invited_by_admin_id, accepted_at) values
  ('20000000-0000-0000-0000-000000000001', null, '00000000-0000-0000-0000-0000000000a2', now()),
  ('20000000-0000-0000-0000-000000000002', null, '00000000-0000-0000-0000-0000000000a2', now());
insert into public.producers (id, member_id, invitation_id, terms_agreed_at, removed_at, created_at) values
  ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000012',
   '20000000-0000-0000-0000-000000000001', now(), null, now() - interval '2 hours'),
  ('30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000022',
   '20000000-0000-0000-0000-000000000002', now(), now(), now() - interval '3 hours');
insert into auth.sessions (id, user_id, aal) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'aal2'),
  ('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'aal1'),
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', 'aal2'),
  ('10000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1', 'aal2'),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', 'aal1'),
  ('10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011', 'aal2');
insert into public.login_sessions (session_id, auth_user_id, second_factor_verified_at) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', now()),
  ('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', null),
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', now()),
  ('10000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1', now()),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', null),
  ('10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011', now());

-- 版の行がないとき(テストの道具が、すべての表の記録を消したあと)は、版を0として扱い、保存すると1になる。
delete from public.shipping_table_revision;
insert into public.shipping_zones (id, name, sort_order) values
  ('40000000-0000-0000-0000-000000000001', '地域A', 1),
  ('40000000-0000-0000-0000-000000000002', '地域B', 2);
insert into public.shipping_zone_prefectures (prefecture_code, zone_id) values (22, '40000000-0000-0000-0000-000000000001');
insert into public.shipping_box_sizes (id, name, sort_order) values ('50000000-0000-0000-0000-000000000001', '小', 1);
insert into public.shipping_rates (box_size_id, from_zone_id, to_zone_id, amount) values ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002', 1200);

select is(
  public.product_save_shipping_box_size('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    null, '版の確かめ', 9::smallint, 1),
  'stale', '版の行がないときに、0でない版を渡すと、保存しない'
);
select is(
  public.product_save_shipping_box_size('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    null, '版の確かめ', 9::smallint, 0),
  'saved', '版の行がないときは、版を0として扱い、保存できる'
);
select is(
  (select revision from public.shipping_table_revision), 1::bigint,
  '版の行がないときに保存すると、版は1になる'
);
select is(
  public.product_delete_shipping_box_size('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    (select id from public.shipping_box_sizes where name = '版の確かめ'), 1),
  'deleted', '版の行を作ったあとも、今の版で保存できる'
);
update public.shipping_table_revision set revision = 7 where id;

-- 運賃表を変えられるのは、ログインを終えた、外されていない管理者だけである(FR-029、AUTH-039)。
select is(
  public.product_save_shipping_zone('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', null, '地域C', 3::smallint, (select revision from public.shipping_table_revision)),
  'rejected', '会員の画面からは、地域を足せない'
);
select is(
  public.product_save_shipping_zone('10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011', null, '地域C', 3::smallint, (select revision from public.shipping_table_revision)),
  'rejected', '2段階目を終えた生産者の画面からは、地域を足せない'
);
select is(
  public.product_save_shipping_zone('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', null, '地域C', 3::smallint, (select revision from public.shipping_table_revision)),
  'rejected', 'ログインの途中のオーナーの画面からは、地域を足せない'
);
select is(
  public.product_save_shipping_zone('10000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1', null, '地域C', 3::smallint, (select revision from public.shipping_table_revision)),
  'rejected', '外したスタッフの画面からは、地域を足せない'
);
select is(
  public.product_save_shipping_zone('10000000-0000-0000-0000-000000000099', '00000000-0000-0000-0000-0000000000a1', null, '地域C', 3::smallint, (select revision from public.shipping_table_revision)),
  'rejected', '記録にないログインの状態では、地域を足せない'
);
select is(
  public.product_delete_shipping_zone('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', '40000000-0000-0000-0000-000000000002', (select revision from public.shipping_table_revision)),
  'rejected', '会員の画面からは、地域を消せない'
);
select is(
  public.product_replace_shipping_zone_prefectures('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', '[]', (select revision from public.shipping_table_revision)),
  'rejected', '会員の画面からは、都道府県が入る地域を変えられない'
);
select is(
  public.product_save_shipping_box_size('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', null, '大', 2::smallint, (select revision from public.shipping_table_revision)),
  'rejected', '会員の画面からは、箱のサイズを足せない'
);
select is(
  public.product_delete_shipping_box_size('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', '50000000-0000-0000-0000-000000000001', (select revision from public.shipping_table_revision)),
  'rejected', '会員の画面からは、箱のサイズを消せない'
);
select is(
  public.product_replace_shipping_rates('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', '50000000-0000-0000-0000-000000000001', '[]', (select revision from public.shipping_table_revision)),
  'rejected', '会員の画面からは、送料を変えられない'
);
select is(
  (select count(*) from public.shipping_zones) + (select count(*) from public.shipping_zone_prefectures)
    + (select count(*) from public.shipping_box_sizes) + (select count(*) from public.shipping_rates),
  5::bigint, '断られた書き込みは、運賃表を変えていない'
);

-- 版が、前に確かめたときから、ちょうど1つ増えたかを返す道具。書き込みが成功するたびに、確かめる。
create temp table revision_seen (revision bigint not null);
insert into revision_seen select revision from public.shipping_table_revision;
create function pg_temp.revision_bumped_once()
returns boolean
language plpgsql
as $$
declare
  v_now bigint;
  v_before bigint;
begin
  select revision into v_now from public.shipping_table_revision;
  select revision into v_before from revision_seen;
  update revision_seen set revision = v_now where true;
  return v_now = v_before + 1;
end;
$$;

-- 版。画面を読み込んだときの版が、今の版と違うときは、何も変えない。
select is(
  (select revision from public.shipping_table_revision), 7::bigint,
  '断られた書き込みは、版を増やしていない'
);
select is(
  public.product_save_shipping_zone('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', null, '地域C', 3::smallint, 6),
  'stale', '古い版の画面からは、地域を足せない'
);
select is(
  public.product_save_shipping_zone('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', null, '地域C', 3::smallint, null),
  'stale', '版がない求めでは、地域を足せない'
);
select is(
  public.product_delete_shipping_zone('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '40000000-0000-0000-0000-000000000002', 6),
  'stale', '古い版の画面からは、地域を消せない'
);
select is(
  public.product_replace_shipping_zone_prefectures('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '[]', 6),
  'stale', '古い版の画面からは、都道府県が入る地域を変えられない'
);
select is(
  public.product_save_shipping_box_size('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', null, '大', 2::smallint, 8),
  'stale', '今より新しい版を渡しても、箱のサイズを足せない'
);
select is(
  public.product_delete_shipping_box_size('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000001', 6),
  'stale', '古い版の画面からは、箱のサイズを消せない'
);
select is(
  public.product_replace_shipping_rates('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000001', '[]', 6),
  'stale', '古い版の画面からは、送料を変えられない'
);
select is(
  (select count(*) from public.shipping_zones) + (select count(*) from public.shipping_zone_prefectures)
    + (select count(*) from public.shipping_box_sizes) + (select count(*) from public.shipping_rates),
  5::bigint, '古い版の書き込みは、運賃表を変えていない'
);
select is(
  public.product_save_shipping_zone('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', null, '地域C', 3::smallint, 6),
  'rejected', '管理者でない人には、版が古いかどうかを答えない'
);

-- 地域(ENT-010)。オーナーとスタッフのどちらも変えられる。
select is(
  public.product_save_shipping_zone('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', null, '地域C', 3::smallint, (select revision from public.shipping_table_revision)),
  'saved', 'スタッフは、地域を足せる'
);
select ok(pg_temp.revision_bumped_once(), '地域を足すと、版が1つ増える');
select is(
  public.product_save_shipping_zone('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', null, '地域C', 4::smallint, (select revision from public.shipping_table_revision)),
  'duplicate', '同じ名前の地域は、足せない'
);
select is(
  public.product_save_shipping_zone('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', null, '', 4::smallint, (select revision from public.shipping_table_revision)),
  'invalid', '名前が空の地域は、足せない'
);
select is(
  public.product_save_shipping_zone('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', null, repeat('あ', 31), 4::smallint, (select revision from public.shipping_table_revision)),
  'invalid', '名前が30文字を超える地域は、足せない'
);
select is(
  public.product_save_shipping_zone('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', null, '地域D', 1000::smallint, (select revision from public.shipping_table_revision)),
  'invalid', '並び順が範囲の外の地域は、足せない'
);
select is(
  (select revision from public.shipping_table_revision), 8::bigint,
  '保存しなかったときは、版は増えない'
);
select is(
  public.product_save_shipping_zone('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '40000000-0000-0000-0000-000000000002', '地域B2', 5::smallint, (select revision from public.shipping_table_revision)),
  'saved', 'オーナーは、地域の名前と並び順を変えられる'
);
select ok(pg_temp.revision_bumped_once(), '地域の名前を変えると、版が1つ増える');
select is(
  (select name || ':' || sort_order from public.shipping_zones where id = '40000000-0000-0000-0000-000000000002'),
  '地域B2:5', '変えた名前と並び順が、保存されている'
);
select is(
  public.product_save_shipping_zone('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '40000000-0000-0000-0000-000000000002', '地域A', 5::smallint, (select revision from public.shipping_table_revision)),
  'duplicate', 'ほかの地域と同じ名前には、変えられない'
);
select is(
  public.product_save_shipping_zone('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '40000000-0000-0000-0000-000000000003', '地域E', 5::smallint, (select revision from public.shipping_table_revision)),
  'not_found', '記録にない地域は、変えられない'
);

-- 都道府県が入る地域。都道府県は、1つの地域にだけ入る。
select is(
  public.product_replace_shipping_zone_prefectures('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    jsonb_build_array(
      jsonb_build_object('prefecture_code', 13, 'zone_id', '40000000-0000-0000-0000-000000000001'),
      jsonb_build_object('prefecture_code', 27, 'zone_id', '40000000-0000-0000-0000-000000000002')), (select revision from public.shipping_table_revision)),
  'saved', '都道府県が入る地域を、まとめて置き換えられる'
);
select ok(pg_temp.revision_bumped_once(), '都道府県が入る地域を置き換えると、版が1つ増える');
select is(
  (select string_agg(prefecture_code || '>' || right(zone_id::text, 1), ',' order by prefecture_code) from public.shipping_zone_prefectures),
  '13>1,27>2', '渡さなかった都道府県(22)は、どの地域にも入らない'
);
select is(
  public.product_replace_shipping_zone_prefectures('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    jsonb_build_array(
      jsonb_build_object('prefecture_code', 13, 'zone_id', '40000000-0000-0000-0000-000000000001'),
      jsonb_build_object('prefecture_code', 13, 'zone_id', '40000000-0000-0000-0000-000000000002')), (select revision from public.shipping_table_revision)),
  'invalid', '同じ都道府県を、2つの地域に入れられない'
);
select is(
  public.product_replace_shipping_zone_prefectures('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    jsonb_build_array(jsonb_build_object('prefecture_code', 48, 'zone_id', '40000000-0000-0000-0000-000000000001')), (select revision from public.shipping_table_revision)),
  'invalid', '都道府県の番号が範囲の外のときは、保存しない'
);
select is(
  public.product_replace_shipping_zone_prefectures('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    jsonb_build_array(jsonb_build_object('prefecture_code', 1, 'zone_id', '40000000-0000-0000-0000-000000000003')), (select revision from public.shipping_table_revision)),
  'invalid', '記録にない地域には、都道府県を入れられない'
);
select is(
  public.product_replace_shipping_zone_prefectures('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    jsonb_build_array(jsonb_build_object('prefecture_code', 1)), (select revision from public.shipping_table_revision)),
  'invalid', '地域を指していない行は、保存しない'
);
select is(
  public.product_replace_shipping_zone_prefectures('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '{"prefecture_code": 1}', (select revision from public.shipping_table_revision)),
  'invalid', '配列でない値は、保存しない'
);
select is(
  (select string_agg(prefecture_code || '>' || right(zone_id::text, 1), ',' order by prefecture_code) from public.shipping_zone_prefectures),
  '13>1,27>2', '保存しなかったときは、前の値が残っている'
);
select throws_ok(
  $$insert into public.shipping_zone_prefectures (prefecture_code, zone_id) values (13, '40000000-0000-0000-0000-000000000002')$$,
  '23505', null, '表の決まりでも、都道府県は2つの地域に入らない'
);

-- 箱のサイズ(ENT-034)。
select is(
  public.product_save_shipping_box_size('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', null, '大', 2::smallint, (select revision from public.shipping_table_revision)),
  'saved', 'スタッフは、箱のサイズを足せる'
);
select ok(pg_temp.revision_bumped_once(), '箱のサイズを足すと、版が1つ増える');
select is(
  public.product_save_shipping_box_size('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', null, '大', 3::smallint, (select revision from public.shipping_table_revision)),
  'duplicate', '同じ名前の箱のサイズは、足せない'
);
select is(
  public.product_save_shipping_box_size('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', null, ' 大 ', 3::smallint, (select revision from public.shipping_table_revision)),
  'invalid', '前後に空白がある名前の箱のサイズは、足せない'
);
select is(
  public.product_save_shipping_box_size('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000001', '小さい箱', 0::smallint, (select revision from public.shipping_table_revision)),
  'saved', '箱のサイズの名前と並び順を変えられる'
);
select ok(pg_temp.revision_bumped_once(), '箱のサイズの名前を変えると、版が1つ増える');
select is(
  public.product_save_shipping_box_size('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000002', '中', 1::smallint, (select revision from public.shipping_table_revision)),
  'not_found', '記録にない箱のサイズは、変えられない'
);

-- 送料(ENT-011)。箱のサイズごとに、まとめて置き換える。
select is(
  public.product_replace_shipping_rates('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000001',
    jsonb_build_array(
      jsonb_build_object('from_zone_id', '40000000-0000-0000-0000-000000000001', 'to_zone_id', '40000000-0000-0000-0000-000000000001', 'amount', 0),
      jsonb_build_object('from_zone_id', '40000000-0000-0000-0000-000000000002', 'to_zone_id', '40000000-0000-0000-0000-000000000001', 'amount', 99999)), (select revision from public.shipping_table_revision)),
  'saved', '送料を、まとめて置き換えられる(0円と99,999円を受け付ける)'
);
select ok(pg_temp.revision_bumped_once(), '送料を置き換えると、版が1つ増える');
select is(
  (select string_agg(right(from_zone_id::text, 1) || '>' || right(to_zone_id::text, 1) || '=' || amount, ',' order by from_zone_id, to_zone_id)
   from public.shipping_rates where box_size_id = '50000000-0000-0000-0000-000000000001'),
  '1>1=0,2>1=99999', '渡さなかった組み合わせ(地域Aから地域B)は、行を持たない'
);
select is(
  public.product_replace_shipping_rates('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000001',
    jsonb_build_array(jsonb_build_object('from_zone_id', '40000000-0000-0000-0000-000000000001', 'to_zone_id', '40000000-0000-0000-0000-000000000001', 'amount', -1)), (select revision from public.shipping_table_revision)),
  'invalid', '0円より小さい送料は、保存しない'
);
select is(
  public.product_replace_shipping_rates('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000001',
    jsonb_build_array(jsonb_build_object('from_zone_id', '40000000-0000-0000-0000-000000000001', 'to_zone_id', '40000000-0000-0000-0000-000000000001', 'amount', 100000)), (select revision from public.shipping_table_revision)),
  'invalid', '99,999円を超える送料は、保存しない'
);
select is(
  public.product_replace_shipping_rates('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000001',
    jsonb_build_array(jsonb_build_object('from_zone_id', '40000000-0000-0000-0000-000000000001', 'to_zone_id', '40000000-0000-0000-0000-000000000001', 'amount', 100.5)), (select revision from public.shipping_table_revision)),
  'invalid', '整数でない送料は、保存しない'
);
select is(
  public.product_replace_shipping_rates('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000001',
    jsonb_build_array(jsonb_build_object('from_zone_id', '40000000-0000-0000-0000-000000000001', 'to_zone_id', '40000000-0000-0000-0000-000000000001')), (select revision from public.shipping_table_revision)),
  'invalid', '額がない行は、保存しない'
);
select is(
  public.product_replace_shipping_rates('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000001',
    jsonb_build_array(
      jsonb_build_object('from_zone_id', '40000000-0000-0000-0000-000000000001', 'to_zone_id', '40000000-0000-0000-0000-000000000001', 'amount', 100),
      jsonb_build_object('from_zone_id', '40000000-0000-0000-0000-000000000001', 'to_zone_id', '40000000-0000-0000-0000-000000000001', 'amount', 200)), (select revision from public.shipping_table_revision)),
  'invalid', '同じ組み合わせを2回渡したときは、保存しない'
);
select is(
  public.product_replace_shipping_rates('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000001',
    jsonb_build_array(jsonb_build_object('from_zone_id', '40000000-0000-0000-0000-000000000001', 'to_zone_id', '40000000-0000-0000-0000-000000000003', 'amount', 100)), (select revision from public.shipping_table_revision)),
  'invalid', '記録にない地域への送料は、保存しない'
);
select is(
  public.product_replace_shipping_rates('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000002', '[]', (select revision from public.shipping_table_revision)),
  'not_found', '記録にない箱のサイズの送料は、保存しない'
);
select is(
  (select string_agg(right(from_zone_id::text, 1) || '>' || right(to_zone_id::text, 1) || '=' || amount, ',' order by from_zone_id, to_zone_id)
   from public.shipping_rates where box_size_id = '50000000-0000-0000-0000-000000000001'),
  '1>1=0,2>1=99999', '保存しなかったときは、前の送料が残っている'
);
select is(
  public.product_replace_shipping_rates('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', (select id from public.shipping_box_sizes where name = '大'),
    jsonb_build_array(jsonb_build_object('from_zone_id', '40000000-0000-0000-0000-000000000001', 'to_zone_id', '40000000-0000-0000-0000-000000000002', 'amount', 500)), (select revision from public.shipping_table_revision)),
  'saved', 'ほかの箱のサイズの送料を保存できる'
);
select ok(pg_temp.revision_bumped_once(), 'ほかの箱のサイズの送料を保存すると、版が1つ増える');
select is(
  (select count(*) from public.shipping_rates where box_size_id = '50000000-0000-0000-0000-000000000001'),
  2::bigint, 'ほかの箱のサイズの送料を置き換えても、この箱のサイズの送料は変わらない'
);

-- 消す。都道府県が入っている地域と、送料が入っている箱のサイズは、消せない。
select is(
  public.product_delete_shipping_zone('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '40000000-0000-0000-0000-000000000001', (select revision from public.shipping_table_revision)),
  'in_use', '都道府県が入っている地域は、消せない'
);
select throws_ok(
  $$delete from public.shipping_zones where id = '40000000-0000-0000-0000-000000000001'$$,
  '23503', null, '表の決まりでも、都道府県が入っている地域は消せない'
);
select is(
  public.product_delete_shipping_zone('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '40000000-0000-0000-0000-000000000003', (select revision from public.shipping_table_revision)),
  'not_found', '記録にない地域は、消せない'
);
select is(
  public.product_delete_shipping_box_size('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000001', (select revision from public.shipping_table_revision)),
  'in_use', '送料が入っている箱のサイズは、消せない'
);
select throws_ok(
  $$delete from public.shipping_box_sizes where id = '50000000-0000-0000-0000-000000000001'$$,
  '23503', null, '表の決まりでも、送料が入っている箱のサイズは消せない'
);
select is(
  public.product_replace_shipping_zone_prefectures('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    jsonb_build_array(jsonb_build_object('prefecture_code', 13, 'zone_id', '40000000-0000-0000-0000-000000000001')), (select revision from public.shipping_table_revision)),
  'saved', '地域Bから、都道府県を外す'
);
select ok(pg_temp.revision_bumped_once(), '都道府県を外すと、版が1つ増える');
select is(
  public.product_delete_shipping_zone('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', '40000000-0000-0000-0000-000000000002', (select revision from public.shipping_table_revision)),
  'deleted', '都道府県が入っていない地域は、消せる'
);
select ok(pg_temp.revision_bumped_once(), '地域を消すと、版が1つ増える');
select is(
  (select string_agg(right(from_zone_id::text, 1) || '>' || right(to_zone_id::text, 1), ',' order by from_zone_id, to_zone_id)
   from public.shipping_rates),
  '1>1', '消した地域の送料(発送元と送り先のどちらも)は、一緒に消える'
);
select is(
  public.product_replace_shipping_rates('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000001', '[]', (select revision from public.shipping_table_revision)),
  'saved', '送料を空にして保存できる'
);
select ok(pg_temp.revision_bumped_once(), '送料を空にして保存すると、版が1つ増える');
select is(
  public.product_delete_shipping_box_size('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000001', (select revision from public.shipping_table_revision)),
  'deleted', '送料が入っていない箱のサイズは、消せる'
);
select ok(pg_temp.revision_bumped_once(), '箱のサイズを消すと、版が1つ増える');
select is(
  public.product_delete_shipping_box_size('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000001', (select revision from public.shipping_table_revision)),
  'not_found', '記録にない箱のサイズは、消せない'
);

select throws_ok(
  $$insert into public.shipping_table_revision (id, revision) values (false, 0)$$,
  '23514', null, '版の表は、1行だけを持つ'
);
select throws_ok(
  $$insert into public.shipping_table_revision default values$$,
  '23505', null, '版の表に、2つ目の行は足せない'
);

-- だれでも読め、直接は書けない(FR-030、AUTH-039)。
select is(
  public.product_replace_shipping_rates('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    (select id from public.shipping_box_sizes where name = '大'),
    jsonb_build_array(jsonb_build_object('from_zone_id', '40000000-0000-0000-0000-000000000001',
      'to_zone_id', '40000000-0000-0000-0000-000000000001', 'amount', 700)), (select revision from public.shipping_table_revision)),
  'saved', '読み取りの確かめのために、送料を1つ入れる'
);
set local role anon;
select is(
  (select count(*) from public.shipping_zones) + (select count(*) from public.shipping_zone_prefectures)
    + (select count(*) from public.shipping_box_sizes),
  4::bigint, 'ログインしていない人は、地域、都道府県が入る地域、箱のサイズを読める'
);
select is(
  (select amount from public.shipping_rates),
  700, 'ログインしていない人は、送料を読める'
);
select is(
  (select count(*) from public.shipping_table_revision), 1::bigint,
  'ログインしていない人は、運賃表の版を読める'
);
select throws_ok(
  $$update public.shipping_table_revision set revision = 0 where id$$,
  '42501', null, 'ログインしていない人は、運賃表の版を書き換えられない'
);
select throws_ok(
  $$insert into public.shipping_zones (name, sort_order) values ('地域X', 9)$$,
  '42501', null, 'ログインしていない人は、地域の表に直接は書けない'
);
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000a1", "role": "authenticated", "aal": "aal2"}';
select is(
  (select count(*) from public.shipping_zones),
  2::bigint, 'ログインしている人は、運賃表を読める'
);
select throws_ok(
  $$update public.shipping_rates set amount = 1$$,
  '42501', null, 'ログインしているオーナーも、送料の表に直接は書けない'
);
select throws_ok(
  $$delete from public.shipping_zone_prefectures$$,
  '42501', null, 'ログインしているオーナーも、都道府県が入る地域の表に直接は書けない'
);
reset role;

select * from finish();
rollback;
