-- 管理者が、生産者の2段階認証の手段の登録をすべて消す(Issue #321)の表と関数を確かめる。
-- Supabase の認証の手段(auth.mfa_factors)とログインの状態(auth.sessions)は、行を直接作って確かめる。
-- ログインしている人の求めは、立場を authenticated にし、アクセストークンの中身(request.jwt.claims)を置いて確かめる。
begin;
select plan(41);

-- 表と関数の権限(AUTH-039〜AUTH-041、TST-036)。
select ok(
  not has_table_privilege('anon', 'public.second_factor_removals', 'select, insert, update, delete')
  and not has_table_privilege('authenticated', 'public.second_factor_removals', 'select, insert, update, delete'),
  '手段を消した記録の表は、anon と authenticated から読み書きできない'
);
select ok(
  has_table_privilege('service_role', 'public.second_factor_removals', 'select')
  and not has_table_privilege('service_role', 'public.second_factor_removals', 'insert, update, delete'),
  '手段を消した記録の表は、service_role が読めるだけで、書き込みは関数で行う'
);
select ok(
  has_function_privilege('service_role', 'public.account_admin_remove_second_factors(uuid, uuid, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.account_admin_remove_second_factors(uuid, uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.account_admin_remove_second_factors(uuid, uuid, uuid)', 'execute'),
  '手段の登録をすべて消す関数は、service_role だけが呼べる'
);
select ok(
  bool_and(
    not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('authenticated', f, 'execute')
    and not has_function_privilege('service_role', f, 'execute')
  ),
  '生産者の会員を返す、中で使う関数は、データの口から呼べない'
)
from unnest(array[
  'public.producer_lock_active_member(uuid)',
  'public.producer_member_id(uuid)'
]::regprocedure[]) f;
select ok(
  has_function_privilege('authenticated', 'public.account_list_producer_second_factor_removals(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.account_list_producer_second_factor_removals(uuid)', 'execute')
  and not has_function_privilege('service_role', 'public.account_list_producer_second_factor_removals(uuid)', 'execute'),
  '手段を消した記録を読む関数は、authenticated だけが呼べる'
);

-- 用意: オーナー O(ログインを終えた a1、ログインの途中 a2)、スタッフ S(ログインを終えた b1)、外したスタッフ R(c1)、
-- 会員 M(d1。生産者でない。手段 M1)、
-- 生産者 P1(役割あり。確認済みの手段 F1、F2 と、未確認の手段 F3。ログインを終えた 11、ログインの途中 13)、
-- 生産者 P2(役割が外れた。確認済みの手段 G1。ログインの状態 21)、
-- 生産者 P3(役割あり。未確認の手段 H1 だけ。ログインの途中 31)、
-- 生産者 P4(役割はあるが、会員が退会している。確認済みの手段 K1)。
delete from public.login_throttles;
delete from public.login_sessions;
delete from public.producer_fee_rate_changes;
delete from public.producer_stripe_notices;
delete from public.sent_notifications;
delete from public.second_factor_removals;
delete from public.expiring_links;
delete from public.producers;
delete from public.producer_invitations;
delete from public.members;
delete from public.admins;
delete from auth.mfa_factors;
delete from auth.sessions;
delete from auth.users;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.com'),
  ('00000000-0000-0000-0000-0000000000b1', 'staff@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'removed@example.com'),
  ('00000000-0000-0000-0000-0000000000d1', 'member@example.com'),
  ('00000000-0000-0000-0000-000000000011', 'p1@example.com'),
  ('00000000-0000-0000-0000-000000000021', 'p2@example.com'),
  ('00000000-0000-0000-0000-000000000031', 'p3@example.com'),
  ('00000000-0000-0000-0000-000000000041', 'p4@example.com');
insert into public.admins (id, auth_user_id, role, removed_at) values
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'owner', null),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', 'staff', null),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c1', 'staff', now());
insert into public.members (id, auth_user_id, terms_agreed_at, withdrawn_at) values
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d1', now(), null),
  ('00000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000011', now(), null),
  ('00000000-0000-0000-0000-000000000022', '00000000-0000-0000-0000-000000000021', now(), null),
  ('00000000-0000-0000-0000-000000000032', '00000000-0000-0000-0000-000000000031', now(), null),
  ('00000000-0000-0000-0000-000000000042', '00000000-0000-0000-0000-000000000041', now(), now());
insert into public.producer_invitations (id, email, invited_by_admin_id, accepted_at) values
  ('20000000-0000-0000-0000-000000000001', null, '00000000-0000-0000-0000-0000000000a2', now()),
  ('20000000-0000-0000-0000-000000000002', null, '00000000-0000-0000-0000-0000000000a2', now()),
  ('20000000-0000-0000-0000-000000000003', null, '00000000-0000-0000-0000-0000000000a2', now()),
  ('20000000-0000-0000-0000-000000000004', null, '00000000-0000-0000-0000-0000000000a2', now());
insert into public.producers (id, member_id, invitation_id, terms_agreed_at, removed_at) values
  ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000012',
   '20000000-0000-0000-0000-000000000001', now(), null),
  ('30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000022',
   '20000000-0000-0000-0000-000000000002', now(), now()),
  ('30000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000032',
   '20000000-0000-0000-0000-000000000003', now(), null),
  ('30000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000042',
   '20000000-0000-0000-0000-000000000004', now(), null);
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at) values
  ('40000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'owner 1', 'totp', 'verified', now(), now()),
  ('40000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', 'staff 1', 'totp', 'verified', now(), now()),
  ('40000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', 'member 1', 'totp', 'verified', now(), now()),
  ('40000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000011', 'p1 1', 'totp', 'verified', now(), now()),
  ('40000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-000000000011', 'p1 2', 'totp', 'verified', now(), now()),
  ('40000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-000000000011', 'p1 3', 'totp', 'unverified', now(), now()),
  ('40000000-0000-0000-0000-000000000061', '00000000-0000-0000-0000-000000000021', 'p2 1', 'totp', 'verified', now(), now()),
  ('40000000-0000-0000-0000-000000000071', '00000000-0000-0000-0000-000000000031', 'p3 1', 'totp', 'unverified', now(), now()),
  ('40000000-0000-0000-0000-000000000081', '00000000-0000-0000-0000-000000000041', 'p4 1', 'totp', 'verified', now(), now());
insert into auth.mfa_challenges (id, factor_id, created_at, ip_address) values
  ('50000000-0000-0000-0000-0000000000f1', '40000000-0000-0000-0000-0000000000f1', now(), '127.0.0.1');
insert into auth.sessions (id, user_id, aal) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'aal2'),
  ('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'aal1'),
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', 'aal2'),
  ('10000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1', 'aal2'),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', 'aal1'),
  ('10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011', 'aal2'),
  ('10000000-0000-0000-0000-000000000013', '00000000-0000-0000-0000-000000000011', 'aal1'),
  ('10000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000021', 'aal1'),
  ('10000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000031', 'aal1');
insert into public.login_sessions (session_id, auth_user_id, second_factor_verified_at) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', now()),
  ('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', null),
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', now()),
  ('10000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1', now()),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', null),
  ('10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011', now()),
  ('10000000-0000-0000-0000-000000000013', '00000000-0000-0000-0000-000000000011', null),
  ('10000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000021', null),
  ('10000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000031', null);

-- 消せるのは、ログインを終えた、外されていない管理者だけである(FR-234、AUTH-039)。
select is(
  (public.account_admin_remove_second_factors('10000000-0000-0000-0000-0000000000d1',
    '00000000-0000-0000-0000-0000000000d1', '30000000-0000-0000-0000-000000000001')).status,
  'rejected',
  '会員の画面からは、生産者の手段の登録を消せない'
);
select is(
  (public.account_admin_remove_second_factors('10000000-0000-0000-0000-000000000011',
    '00000000-0000-0000-0000-000000000011', '30000000-0000-0000-0000-000000000001')).status,
  'rejected',
  '2段階目を終えた生産者は、この関数で、自分の手段の登録を消せない'
);
select is(
  (public.account_admin_remove_second_factors('10000000-0000-0000-0000-0000000000a2',
    '00000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-000000000001')).status,
  'rejected',
  'ログインの途中のオーナーの画面からは、生産者の手段の登録を消せない'
);
select is(
  (public.account_admin_remove_second_factors('10000000-0000-0000-0000-0000000000c1',
    '00000000-0000-0000-0000-0000000000c1', '30000000-0000-0000-0000-000000000001')).status,
  'rejected',
  '外したスタッフは、生産者の手段の登録を消せない'
);
select is(
  (public.account_admin_remove_second_factors('10000000-0000-0000-0000-000000000099',
    '00000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-000000000001')).status,
  'rejected',
  '記録にないログインの状態(ログインしていない人)からは、生産者の手段の登録を消せない'
);

-- 消す相手は、役割が外れていない生産者で、退会していない会員だけである(FR-234)。
select is(
  (public.account_admin_remove_second_factors('10000000-0000-0000-0000-0000000000a1',
    '00000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-000000000099')).status,
  'not_producer',
  '記録にない生産者の手段は、消さない'
);
select is(
  (public.account_admin_remove_second_factors('10000000-0000-0000-0000-0000000000a1',
    '00000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-000000000002')).status,
  'not_producer',
  '役割が外れた生産者の手段は、消さない'
);
select is(
  (public.account_admin_remove_second_factors('10000000-0000-0000-0000-0000000000a1',
    '00000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-000000000004')).status,
  'not_producer',
  '会員が退会している生産者の手段は、消さない'
);
select is(
  (public.account_admin_remove_second_factors('10000000-0000-0000-0000-0000000000a1',
    '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000d2')).status,
  'not_producer',
  '生産者の役割がない会員の手段は、会員の id を渡しても、消さない'
);
select is(
  (public.account_admin_remove_second_factors('10000000-0000-0000-0000-0000000000a1',
    '00000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-000000000003')).status,
  'no_factors',
  '確認済みの手段がない生産者では、何も消さない'
);
select ok(
  (select count(*) from auth.mfa_factors) = 9
  and (select count(*) from auth.mfa_challenges) = 1
  and (select count(*) from auth.sessions) = 9
  and (select count(*) from public.login_sessions) = 9
  and not exists (select 1 from public.second_factor_removals)
  and not exists (select 1 from public.sent_notifications),
  '断ったときと、確認済みの手段がないときは、手段もログインの状態も消さず、記録も知らせも作らない'
);

-- スタッフが、生産者 P1 の手段の登録をすべて消す(FR-234)。
create temporary table removal_result on commit drop as
select status, notification_ids
from public.account_admin_remove_second_factors('10000000-0000-0000-0000-0000000000b1',
  '00000000-0000-0000-0000-0000000000b1', '30000000-0000-0000-0000-000000000001');
select is(
  (select status from removal_result),
  'removed',
  'スタッフは、役割のある生産者の手段の登録を、すべて消せる(FR-234)'
);
select is(
  (select count(*)::integer from auth.mfa_factors where user_id = '00000000-0000-0000-0000-000000000011'),
  0,
  '確認済みの手段と、未確認の手段を、すべて消す'
);
select is(
  (select count(*)::integer from auth.mfa_challenges),
  0,
  '消した手段の challenge も消える'
);
select is(
  (select count(*)::integer from auth.sessions where user_id = '00000000-0000-0000-0000-000000000011'),
  0,
  'その人の Supabase の認証のログインの状態を、ログインの途中のものも含めて、すべて消す(FR-245)'
);
select is(
  (select count(*)::integer from public.login_sessions where auth_user_id = '00000000-0000-0000-0000-000000000011'),
  0,
  'その人のサイトのログインの状態の記録を、すべて消す(FR-245、AUTH-031)'
);
select ok(
  (select count(*) from auth.mfa_factors) = 6
  and (select count(*) from auth.sessions) = 7
  and (select count(*) from public.login_sessions) = 7,
  'ほかの人の手段とログインの状態は、消さない'
);
select results_eq(
  $$select removed_member_id, removed_admin_id, removed_by_admin_id, removed_at = now()
    from public.second_factor_removals$$,
  $$values ('00000000-0000-0000-0000-000000000012'::uuid, null::uuid,
    '00000000-0000-0000-0000-0000000000b2'::uuid, true)$$,
  '消すと、消された人、操作した管理者、日時が記録される(FR-254)'
);
select results_eq(
  $$select n.id = (select notification_ids[1] from removal_result), n.kind, n.recipient_member_id,
      n.second_factor_removal_id = (select id from public.second_factor_removals), n.sent_at is null
    from public.sent_notifications n$$,
  $$values (true, 'second_factor_all_removed'::text, '00000000-0000-0000-0000-000000000012'::uuid, true, true)$$,
  '消すと、本人への削除の知らせを、消した記録を指して、1件だけ記録し、その id を返す(FR-228)'
);
select is(
  (select cardinality(notification_ids) from removal_result),
  1,
  '返す知らせの id は、1件だけである'
);

-- 続けてもう一度呼ばれても、記録と知らせは増えない。
select is(
  (public.account_admin_remove_second_factors('10000000-0000-0000-0000-0000000000b1',
    '00000000-0000-0000-0000-0000000000b1', '30000000-0000-0000-0000-000000000001')).status,
  'no_factors',
  '消したあとに、もう一度呼ばれたときは、何も消さない'
);
select ok(
  (select count(*) from public.second_factor_removals) = 1
  and (select count(*) from public.sent_notifications) = 1,
  'もう一度呼ばれても、記録と知らせは1件のままである'
);

-- 生産者が手段を登録し直したあと、オーナーが消す。
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at) values
  ('40000000-0000-0000-0000-0000000000f4', '00000000-0000-0000-0000-000000000011', 'p1 4', 'totp', 'verified', now(), now());
select is(
  (public.account_admin_remove_second_factors('10000000-0000-0000-0000-0000000000a1',
    '00000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-000000000001')).status,
  'removed',
  'オーナーも、役割のある生産者の手段の登録を、すべて消せる(FR-234)'
);
select ok(
  (select count(*) from public.second_factor_removals) = 2
  and (select count(*) from public.sent_notifications where kind = 'second_factor_all_removed') = 2,
  '消した操作ごとに、記録と知らせが1件ずつ残る'
);

-- 表の決まり。
select throws_ok(
  $$insert into public.sent_notifications (id, kind, recipient_member_id) values
    (gen_random_uuid(), 'second_factor_all_removed', '00000000-0000-0000-0000-000000000012')$$,
  '23514',
  null,
  '手段の登録をすべて消した知らせは、消した記録を指さずには記録できない'
);
select throws_ok(
  $$insert into public.sent_notifications (id, kind, recipient_member_id, second_factor_removal_id)
    select gen_random_uuid(), 'second_factor_all_removed', '00000000-0000-0000-0000-000000000012', id
    from public.second_factor_removals limit 1$$,
  '23505',
  null,
  '1つの消した記録に、知らせを2件は記録できない'
);
select throws_ok(
  $$insert into public.sent_notifications (id, kind, recipient_member_id, second_factor_id, second_factor_removal_id)
    select gen_random_uuid(), 'second_factor_removed', '00000000-0000-0000-0000-000000000012',
      '40000000-0000-0000-0000-0000000000f1', id
    from public.second_factor_removals limit 1$$,
  '23514',
  null,
  'ほかの種類の知らせは、消した記録を指せない'
);
select throws_ok(
  $$insert into public.second_factor_removals (removed_by_admin_id) values ('00000000-0000-0000-0000-0000000000a2')$$,
  '23514',
  null,
  '消した記録は、消された人を指さずには作れない'
);
select throws_ok(
  $$insert into public.second_factor_removals (removed_member_id, removed_admin_id, removed_by_admin_id) values
    ('00000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-0000000000b2',
     '00000000-0000-0000-0000-0000000000a2')$$,
  '23514',
  null,
  '消した記録の消された人は、会員と管理者の両方を指せない'
);

-- 読み取り(SCR-048、SCR-007。FR-254): ログインを終えた管理者だけが読める。
-- 1つの書き込みの中では now() が同じ値のため、記録の日時をずらして確かめる。
update public.second_factor_removals set removed_at = now() - interval '1 minute'
where removed_by_admin_id = '00000000-0000-0000-0000-0000000000b2';

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000b1", "session_id": "10000000-0000-0000-0000-0000000000b1", "role": "authenticated", "aal": "aal2"}';
select results_eq(
  $$select removed_by_email, removed_at = now()
    from public.account_list_producer_second_factor_removals('30000000-0000-0000-0000-000000000001')$$,
  $$values ('owner@example.com'::text, true), ('staff@example.com'::text, false)$$,
  'スタッフは、生産者の手段を消した記録を、新しい順に、操作した管理者のメールアドレスとともに読める(FR-254)'
);
select is_empty(
  $$select * from public.account_list_producer_second_factor_removals('30000000-0000-0000-0000-000000000003')$$,
  'ほかの生産者の詳細には、その記録を返さない'
);
select is_empty(
  $$select * from public.account_list_producer_second_factor_removals('30000000-0000-0000-0000-000000000099')$$,
  '記録にない生産者では、記録を返さない'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000a1", "role": "authenticated", "aal": "aal2"}';
select is(
  (select count(*)::integer
   from public.account_list_producer_second_factor_removals('30000000-0000-0000-0000-000000000001')),
  2,
  'オーナーは、生産者の手段を消した記録を読める'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000a2", "role": "authenticated", "aal": "aal1"}';
select is_empty(
  $$select * from public.account_list_producer_second_factor_removals('30000000-0000-0000-0000-000000000001')$$,
  'ログインの途中のオーナーは、手段を消した記録を読めない'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000c1", "session_id": "10000000-0000-0000-0000-0000000000c1", "role": "authenticated", "aal": "aal2"}';
select is_empty(
  $$select * from public.account_list_producer_second_factor_removals('30000000-0000-0000-0000-000000000001')$$,
  '外したスタッフは、手段を消した記録を読めない'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000d1", "session_id": "10000000-0000-0000-0000-0000000000d1", "role": "authenticated"}';
select is_empty(
  $$select * from public.account_list_producer_second_factor_removals('30000000-0000-0000-0000-000000000001')$$,
  '会員は、手段を消した記録を読めない'
);
reset role;

select * from finish();
rollback;
