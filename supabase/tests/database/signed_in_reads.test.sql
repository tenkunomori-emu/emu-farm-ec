-- ログインしている人が、その人のログインの状態で読むもの(Issue #324)を確かめる。
-- 生産者が自分の行だけを読めること(「読み書きできる範囲」の「生産者と商品」、AUTH-039、AUTH-040)と、
-- ログインしている人が自分の確認済みの2段階認証の手段の数を読めること(AUTH-023、AUTH-040)である。
-- ログインしている人の求めは、立場を authenticated にし、アクセストークンの中身(request.jwt.claims)を置いて確かめる。
begin;
select plan(25);

-- 表と関数の権限(AUTH-039〜AUTH-041、TST-036)。
select ok(
  has_table_privilege('authenticated', 'public.producers', 'select')
  and not has_table_privilege('authenticated', 'public.producers', 'insert, update, delete')
  and not has_table_privilege('anon', 'public.producers', 'select, insert, update, delete'),
  '生産者の表は、authenticated が読めるだけで、anon は読み書きできない'
);
select ok(
  bool_and(
    has_function_privilege('authenticated', f, 'execute')
    and not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('service_role', f, 'execute')
  ),
  '今の生産者の id と、確認済みの手段の数を返す関数は、authenticated だけが呼べる'
)
from unnest(array[
  'private.producer_current_producer_id()',
  'public.account_current_verified_factor_count()'
]::regprocedure[]) f;
select policies_are(
  'public', 'producers', array['producers_select_own'],
  '生産者の表の行ごとの決まりは、自分の行を読むものだけである'
);

-- 用意: 会員 M(d1)、生産者 P1(11。2段階目を終えた 11、ログインの途中 12、1時間を過ぎたログインの途中 13、
-- 記録にないログインの状態 14)、生産者 P2(21)、役割が外れた生産者 PR(31。会員は退会していない)、
-- 退会した会員 W(41)、オーナー O(a1)。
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
  ('00000000-0000-0000-0000-0000000000d1', 'member@example.com'),
  ('00000000-0000-0000-0000-000000000011', 'p1@example.com'),
  ('00000000-0000-0000-0000-000000000021', 'p2@example.com'),
  ('00000000-0000-0000-0000-000000000031', 'removed@example.com'),
  ('00000000-0000-0000-0000-000000000041', 'withdrawn@example.com');
insert into public.admins (id, auth_user_id, role, removed_at) values
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'owner', null);
insert into public.members (id, auth_user_id, terms_agreed_at, withdrawn_at) values
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d1', now(), null),
  ('00000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000011', now(), null),
  ('00000000-0000-0000-0000-000000000022', '00000000-0000-0000-0000-000000000021', now(), null),
  ('00000000-0000-0000-0000-000000000032', '00000000-0000-0000-0000-000000000031', now(), null),
  ('00000000-0000-0000-0000-000000000042', '00000000-0000-0000-0000-000000000041', now(), now());
insert into public.producer_invitations (id, email, invited_by_admin_id, accepted_at) values
  ('20000000-0000-0000-0000-000000000001', null, '00000000-0000-0000-0000-0000000000a2', now()),
  ('20000000-0000-0000-0000-000000000002', null, '00000000-0000-0000-0000-0000000000a2', now()),
  ('20000000-0000-0000-0000-000000000003', null, '00000000-0000-0000-0000-0000000000a2', now());
insert into public.producers (id, member_id, invitation_id, terms_agreed_at, removed_at) values
  ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000012',
   '20000000-0000-0000-0000-000000000001', now(), null),
  ('30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000022',
   '20000000-0000-0000-0000-000000000002', now(), null),
  ('30000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000032',
   '20000000-0000-0000-0000-000000000003', now(), now());
insert into auth.sessions (id, user_id, aal) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'aal2'),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', 'aal1'),
  ('10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011', 'aal2'),
  ('10000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000011', 'aal1'),
  ('10000000-0000-0000-0000-000000000013', '00000000-0000-0000-0000-000000000011', 'aal1'),
  ('10000000-0000-0000-0000-000000000014', '00000000-0000-0000-0000-000000000011', 'aal2'),
  ('10000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000021', 'aal2'),
  ('10000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000031', 'aal1'),
  ('10000000-0000-0000-0000-000000000041', '00000000-0000-0000-0000-000000000041', 'aal1');
insert into public.login_sessions (session_id, auth_user_id, second_factor_verified_at, created_at) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', now(), now()),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', null, now()),
  ('10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011', now(), now()),
  ('10000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000011', null, now()),
  ('10000000-0000-0000-0000-000000000013', '00000000-0000-0000-0000-000000000011', null, now() - interval '2 hours'),
  ('10000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000021', now(), now()),
  ('10000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000031', null, now()),
  ('10000000-0000-0000-0000-000000000041', '00000000-0000-0000-0000-000000000041', null, now());
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at) values
  ('40000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'owner 1', 'totp', 'verified', now(), now()),
  ('40000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011', 'p1 1', 'totp', 'verified', now(), now()),
  ('40000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000011', 'p1 2', 'totp', 'verified', now(), now()),
  ('40000000-0000-0000-0000-000000000013', '00000000-0000-0000-0000-000000000011', 'p1 3', 'totp', 'unverified', now(), now()),
  ('40000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000021', 'p2 1', 'totp', 'verified', now(), now()),
  ('40000000-0000-0000-0000-000000000041', '00000000-0000-0000-0000-000000000041', 'withdrawn 1', 'totp', 'verified', now(), now());

set local role authenticated;

-- 生産者 P1 の、2段階目を終えたログインの状態。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000000011", "session_id": "10000000-0000-0000-0000-000000000011", "role": "authenticated", "aal": "aal2"}';
select results_eq(
  $$select id from public.producers$$,
  $$values ('30000000-0000-0000-0000-000000000001'::uuid)$$,
  '生産者は、生産者の表の自分の行だけを読める'
);
select is(
  private.producer_current_producer_id(),
  '30000000-0000-0000-0000-000000000001'::uuid,
  '生産者には、今の生産者の id が返る'
);
select is(
  public.account_current_verified_factor_count(),
  2,
  '確認済みの手段の数は、自分の確認済みの手段だけを数える(未確認の手段は数えない)'
);
select throws_ok(
  $$update public.producers set application_fee_percent = 1$$,
  '42501',
  null,
  '生産者は、自分の行も書き換えられない(率、Stripe のアカウントの ID、役割が外れた日時を書けないようにする)'
);
select throws_ok(
  $$insert into public.producers (member_id, invitation_id, terms_agreed_at)
    values ('00000000-0000-0000-0000-0000000000d2', '20000000-0000-0000-0000-000000000001', now())$$,
  '42501',
  null,
  '生産者は、生産者の行を作れない'
);
select throws_ok(
  $$delete from public.producers$$,
  '42501',
  null,
  '生産者は、生産者の行を消せない'
);

-- 生産者 P1 の、ログインの途中(2段階目を終えていない)。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000000011", "session_id": "10000000-0000-0000-0000-000000000012", "role": "authenticated", "aal": "aal1"}';
select is_empty(
  $$select id from public.producers$$,
  'ログインの途中の生産者は、生産者の表を読めない(AUTH-013)'
);
select is(
  private.producer_current_producer_id(),
  null,
  'ログインの途中の生産者には、今の生産者の id が返らない'
);
select is(
  public.account_current_verified_factor_count(),
  2,
  'ログインの途中の人は、自分の確認済みの手段の数を読める(SCR-025 の表示。AUTH-023)'
);

-- 生産者 P1 の、1時間を過ぎたログインの途中。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000000011", "session_id": "10000000-0000-0000-0000-000000000013", "role": "authenticated", "aal": "aal1"}';
select is(
  public.account_current_verified_factor_count(),
  null,
  '1時間を過ぎたログインの途中では、手段の数が返らない(AUTH-023)'
);

-- 生産者 P1 の、記録にないログインの状態(ログアウトしたあとの、期限が残っているアクセストークン)。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000000011", "session_id": "10000000-0000-0000-0000-000000000014", "role": "authenticated", "aal": "aal2"}';
select is_empty(
  $$select id from public.producers$$,
  '記録にないログインの状態では、生産者の表を読めない(AUTH-040)'
);
select is(
  public.account_current_verified_factor_count(),
  null,
  '記録にないログインの状態では、手段の数が返らない(AUTH-040)'
);

-- 生産者 P2。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000000021", "session_id": "10000000-0000-0000-0000-000000000021", "role": "authenticated", "aal": "aal2"}';
select results_eq(
  $$select id from public.producers$$,
  $$values ('30000000-0000-0000-0000-000000000002'::uuid)$$,
  'ほかの生産者の行は読めない(TST-036)'
);
select is(
  public.account_current_verified_factor_count(),
  1,
  'ほかの人の手段は数えない'
);

-- 役割が外れた生産者 PR(会員は退会していない)。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000000031", "session_id": "10000000-0000-0000-0000-000000000031", "role": "authenticated", "aal": "aal1"}';
select is_empty(
  $$select id from public.producers$$,
  '役割が外れた生産者は、自分の行も読めない(TRN-045)'
);
select is(
  private.producer_current_producer_id(),
  null,
  '役割が外れた生産者には、今の生産者の id が返らない'
);

-- 生産者でない会員 M。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000d1", "session_id": "10000000-0000-0000-0000-0000000000d1", "role": "authenticated", "aal": "aal1"}';
select is_empty(
  $$select id from public.producers$$,
  '生産者でない会員は、生産者の表を読めない'
);
select is(
  public.account_current_verified_factor_count(),
  0,
  '手段のない人には、0 が返る'
);

-- 退会した会員 W。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000000041", "session_id": "10000000-0000-0000-0000-000000000041", "role": "authenticated", "aal": "aal1"}';
select is(
  public.account_current_verified_factor_count(),
  null,
  '退会した会員には、手段の数が返らない'
);

-- オーナー O。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000a1", "role": "authenticated", "aal": "aal2"}';
select is_empty(
  $$select id from public.producers$$,
  '管理者は、生産者の表を直接は読まない(管理者は、生産者の一覧と詳細の関数で読む)'
);
select is(
  public.account_current_verified_factor_count(),
  1,
  '管理者も、自分の確認済みの手段の数を読める'
);

-- ログインしていない人。
reset role;
set local role anon;
select throws_ok(
  $$select id from public.producers$$,
  '42501',
  null,
  'ログインしていない人は、生産者の表を読めない'
);
reset role;

select * from finish();
rollback;
