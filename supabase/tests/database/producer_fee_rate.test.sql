-- 生産者の一覧と詳細、アプリケーション手数料の率の変更(Issue #320)の表と関数を確かめる。
-- ログインしている人の求めは、立場を authenticated にし、アクセストークンの中身(request.jwt.claims)を置いて確かめる。
begin;
select plan(37);

-- 表と関数の権限(AUTH-039〜AUTH-041、TST-036)。
select ok(
  not has_table_privilege('anon', 'public.producer_fee_rate_changes', 'select, insert, update, delete')
  and not has_table_privilege('authenticated', 'public.producer_fee_rate_changes', 'select, insert, update, delete'),
  '率を変えた記録の表は、anon と authenticated から読み書きできない'
);
select ok(
  has_table_privilege('service_role', 'public.producer_fee_rate_changes', 'select')
  and not has_table_privilege('service_role', 'public.producer_fee_rate_changes', 'insert, update, delete'),
  '率を変えた記録の表は、service_role が読めるだけで、書き込みは関数で行う'
);
select ok(
  has_function_privilege('service_role', 'public.producer_change_fee_rate(uuid, uuid, uuid, numeric)', 'execute')
  and not has_function_privilege('anon', 'public.producer_change_fee_rate(uuid, uuid, uuid, numeric)', 'execute')
  and not has_function_privilege('authenticated', 'public.producer_change_fee_rate(uuid, uuid, uuid, numeric)', 'execute')
  and not has_function_privilege('anon', 'public.producer_lock_signed_in_owner(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.producer_lock_signed_in_owner(uuid, uuid)', 'execute')
  and not has_function_privilege('service_role', 'public.producer_lock_signed_in_owner(uuid, uuid)', 'execute'),
  '率を変える関数は service_role だけが呼べ、中で使う関数は、データの口から呼べない'
);
select ok(
  bool_and(
    has_function_privilege('authenticated', f, 'execute')
    and not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('service_role', f, 'execute')
  ),
  '生産者の一覧、詳細、率を変えた記録を読む関数は、authenticated だけが呼べる'
)
from unnest(array[
  'public.producer_list_producers()',
  'public.producer_get_detail(uuid)',
  'public.producer_list_fee_rate_changes(uuid)'
]::regprocedure[]) f;

-- 用意: オーナー O(ログインを終えた a1、ログインの途中 a2)、スタッフ S(ログインを終えた b1)、
-- 外したスタッフ R(c1)、会員 M(d1)、生産者 P1(役割あり。2段階目を終えた 11)、生産者 P2(役割が外れ、会員は退会した)。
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

-- 率を変えられるのは、ログインを終えた、外されていないオーナーだけである(FR-015、AUTH-039)。
select is(
  public.producer_change_fee_rate('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1',
    '30000000-0000-0000-0000-000000000001', 10),
  'rejected',
  '会員の画面からは、率を変えられない'
);
select is(
  public.producer_change_fee_rate('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1',
    '30000000-0000-0000-0000-000000000001', 10),
  'rejected',
  'ログインの途中のオーナーの画面からは、率を変えられない'
);
select is(
  public.producer_change_fee_rate('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1',
    '30000000-0000-0000-0000-000000000001', 10),
  'rejected',
  'スタッフは、率を変えられない(FR-015)'
);
select is(
  public.producer_change_fee_rate('10000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1',
    '30000000-0000-0000-0000-000000000001', 10),
  'rejected',
  '外したスタッフは、率を変えられない'
);
select is(
  public.producer_change_fee_rate('10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011',
    '30000000-0000-0000-0000-000000000001', 10),
  'rejected',
  '2段階目を終えた生産者は、自分の率も変えられない(FR-015)'
);
select is(
  public.producer_change_fee_rate('10000000-0000-0000-0000-000000000099', '00000000-0000-0000-0000-0000000000a1',
    '30000000-0000-0000-0000-000000000001', 10),
  'rejected',
  '記録にないログインの状態(ログインしていない人)からは、率を変えられない(FR-015)'
);

-- 率は、0以上100未満、小数2桁までだけを受け付ける。
select is(
  public.producer_change_fee_rate('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    '30000000-0000-0000-0000-000000000001', -1),
  'invalid_percent',
  '0より小さい率は、受け付けない'
);
select is(
  public.producer_change_fee_rate('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    '30000000-0000-0000-0000-000000000001', 100),
  'invalid_percent',
  '100以上の率は、受け付けない'
);
select is(
  public.producer_change_fee_rate('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    '30000000-0000-0000-0000-000000000001', 12.345),
  'invalid_percent',
  '小数3桁の率は、受け付けない'
);
select is(
  public.producer_change_fee_rate('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    '30000000-0000-0000-0000-000000000001', null),
  'invalid_percent',
  '空の率は、受け付けない'
);
select is(
  public.producer_change_fee_rate('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    '30000000-0000-0000-0000-000000000099', 10),
  'not_found',
  '記録にない生産者の率は、変えない'
);
select is(
  public.producer_change_fee_rate('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    '30000000-0000-0000-0000-000000000002', 10),
  'removed',
  '役割が外れた生産者の率は、変えない'
);
select is(
  public.producer_change_fee_rate('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    '30000000-0000-0000-0000-000000000001', 15),
  'unchanged',
  '今の率と同じときは、何も変えない'
);
select ok(
  (select application_fee_percent from public.producers where id = '30000000-0000-0000-0000-000000000001') = 15
  and (select application_fee_percent from public.producers where id = '30000000-0000-0000-0000-000000000002') = 15
  and not exists (select 1 from public.producer_fee_rate_changes),
  '断ったときと、今の率と同じときは、率を変えず、記録も作らない'
);

-- オーナーは、率を変えられ、変えた記録が残る(FR-015、FR-279)。
select is(
  public.producer_change_fee_rate('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    '30000000-0000-0000-0000-000000000001', 12.5),
  'changed',
  'オーナーは、率を変えられる(FR-015)'
);
select is(
  (select application_fee_percent from public.producers where id = '30000000-0000-0000-0000-000000000001'),
  12.50::numeric,
  '変えると、生産者の率が変わる'
);
select results_eq(
  $$select producer_id, changed_by_admin_id, previous_percent, new_percent, changed_at = now()
    from public.producer_fee_rate_changes$$,
  $$values ('30000000-0000-0000-0000-000000000001'::uuid, '00000000-0000-0000-0000-0000000000a2'::uuid,
    15.00::numeric, 12.50::numeric, true)$$,
  '変えると、操作したオーナー、日時、変える前と変えたあとの率が記録される(FR-279)'
);
select is(
  public.producer_change_fee_rate('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    '30000000-0000-0000-0000-000000000001', 0),
  'changed',
  '率は、0にできる'
);
select is(
  public.producer_change_fee_rate('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    '30000000-0000-0000-0000-000000000001', 99.99),
  'changed',
  '率は、99.99にできる'
);

-- 読み取り(SCR-047、SCR-048。FR-196、FR-279): ログインを終えた管理者だけが読める。
-- 1つの書き込みの中では now() が同じ値のため、記録の日時をずらして確かめる。
update public.producer_fee_rate_changes set changed_at = now() - interval '2 minutes' where new_percent = 12.5;
update public.producer_fee_rate_changes set changed_at = now() - interval '1 minute' where new_percent = 0;

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000a1", "role": "authenticated", "aal": "aal2"}';
select results_eq(
  $$select producer_id, email, removed_at is not null from public.producer_list_producers()$$,
  $$values ('30000000-0000-0000-0000-000000000001'::uuid, 'p1@example.com'::text, false),
    ('30000000-0000-0000-0000-000000000002'::uuid, null::text, true)$$,
  'オーナーは、役割が外れた生産者を含む生産者を、役割が付いた順(新しい順)に読める(FR-196)'
);
select results_eq(
  $$select email, application_fee_percent, removed_at is not null, viewer_is_owner
    from public.producer_get_detail('30000000-0000-0000-0000-000000000001')$$,
  $$values ('p1@example.com'::text, 99.99::numeric, false, true)$$,
  'オーナーは、生産者の詳細を読め、オーナーであることが返る'
);
select results_eq(
  $$select email, removed_at is not null from public.producer_get_detail('30000000-0000-0000-0000-000000000002')$$,
  $$values (null::text, true)$$,
  '役割が外れた生産者の詳細も読める(FR-196)。会員のアカウントが消えているときは、メールアドレスは空である'
);
select is_empty(
  $$select * from public.producer_get_detail('30000000-0000-0000-0000-000000000099')$$,
  '記録にない生産者の詳細は、返さない'
);
select results_eq(
  $$select previous_percent, new_percent, changed_by_email
    from public.producer_list_fee_rate_changes('30000000-0000-0000-0000-000000000001')$$,
  $$values (0.00::numeric, 99.99::numeric, 'owner@example.com'::text),
    (12.50::numeric, 0.00::numeric, 'owner@example.com'::text),
    (15.00::numeric, 12.50::numeric, 'owner@example.com'::text)$$,
  '率を変えた記録を、新しい順に、操作したオーナーのメールアドレスとともに読める(FR-279)'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000b1", "session_id": "10000000-0000-0000-0000-0000000000b1", "role": "authenticated", "aal": "aal2"}';
select results_eq(
  $$select viewer_is_owner from public.producer_get_detail('30000000-0000-0000-0000-000000000001')$$,
  $$values (false)$$,
  'スタッフは、生産者の詳細を読め、オーナーでないことが返る'
);
select is(
  (select count(*)::integer from public.producer_list_producers()),
  2,
  'スタッフは、生産者の一覧を読める'
);
select is(
  (select count(*)::integer from public.producer_list_fee_rate_changes('30000000-0000-0000-0000-000000000001')),
  3,
  'スタッフは、率を変えた記録を読める'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000a2", "role": "authenticated", "aal": "aal1"}';
select is_empty(
  $$select * from public.producer_list_producers()
    union all select producer_id, email, role_granted_at, removed_at
      from public.producer_get_detail('30000000-0000-0000-0000-000000000001')$$,
  'ログインの途中のオーナーは、生産者の一覧と詳細を読めない'
);
select is_empty(
  $$select * from public.producer_list_fee_rate_changes('30000000-0000-0000-0000-000000000001')$$,
  'ログインの途中のオーナーは、率を変えた記録を読めない'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000c1", "session_id": "10000000-0000-0000-0000-0000000000c1", "role": "authenticated", "aal": "aal2"}';
select is_empty(
  $$select * from public.producer_list_producers()
    union all select producer_id, email, role_granted_at, removed_at
      from public.producer_get_detail('30000000-0000-0000-0000-000000000001')$$,
  '外したスタッフは、生産者の一覧と詳細を読めない'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000000011", "session_id": "10000000-0000-0000-0000-000000000011", "role": "authenticated", "aal": "aal2"}';
select is_empty(
  $$select * from public.producer_list_producers()
    union all select producer_id, email, role_granted_at, removed_at
      from public.producer_get_detail('30000000-0000-0000-0000-000000000001')$$,
  '2段階目を終えた生産者は、自分を含め、生産者の一覧と詳細を読めない'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000d1", "session_id": "10000000-0000-0000-0000-0000000000d1", "role": "authenticated"}';
select is_empty(
  $$select * from public.producer_list_producers()
    union all select producer_id, email, role_granted_at, removed_at
      from public.producer_get_detail('30000000-0000-0000-0000-000000000001')$$,
  '会員は、生産者の一覧と詳細を読めない'
);
select is_empty(
  $$select * from public.producer_list_fee_rate_changes('30000000-0000-0000-0000-000000000001')$$,
  '会員は、率を変えた記録を読めない'
);
reset role;

select * from finish();
rollback;
