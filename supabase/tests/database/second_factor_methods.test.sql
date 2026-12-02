-- 2段階認証の手段の追加と削除(Issue #249)の表と関数を確かめる。
-- Supabase の認証の手段(auth.mfa_factors)とログインの状態(auth.sessions の aal と factor_id)は、行を直接作って確かめる。
begin;
select plan(36);

-- 関数の権限(AUTH-039〜AUTH-041、TST-036)。
select ok(
  bool_and(
    has_function_privilege('service_role', f, 'execute')
    and not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('authenticated', f, 'execute')
  ),
  '手段の追加と削除の関数は、service_role だけが呼べる'
)
from unnest(array[
  'public.account_record_reauthentication(uuid, uuid, bytea)',
  'public.account_reauthentication_valid(uuid, uuid)',
  'public.account_finish_second_factor_addition(uuid, uuid)',
  'public.account_remove_second_factor(uuid, uuid, uuid, bytea)'
]::regprocedure[]) f;
select ok(
  bool_and(
    not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('authenticated', f, 'execute')
    and not has_function_privilege('service_role', f, 'execute')
  ),
  '中で使う関数は、データの口から呼べない'
)
from unnest(array[
  'public.account_notification_recipient(uuid)',
  'public.account_record_registered_factor_notifications(uuid)',
  'public.account_lock_signed_in_session(uuid, uuid)'
]::regprocedure[]) f;

-- 用意: スタッフ S(手段 F1、F2 を登録済み)、会員 M(2段階認証が要らない)、オーナー O(ほかの人)。
delete from public.login_throttles;
delete from public.login_sessions;
delete from public.sent_notifications;
delete from public.expiring_links;
delete from public.members;
delete from public.admins;
delete from auth.mfa_factors;
delete from auth.sessions;
delete from auth.users;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.com'),
  ('00000000-0000-0000-0000-0000000000b1', 'staff@example.com'),
  ('00000000-0000-0000-0000-0000000000d1', 'member@example.com');
insert into public.admins (id, auth_user_id, role) values
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'owner'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', 'staff');
insert into public.members (id, auth_user_id, terms_agreed_at) values
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d1', now());
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at) values
  ('40000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000b1', 'staff 1', 'totp', 'verified', now(), now()),
  ('40000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000b1', 'staff 2', 'totp', 'verified', now(), now()),
  ('40000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'owner 1', 'totp', 'verified', now(), now());
insert into auth.mfa_challenges (id, factor_id, created_at, ip_address) values
  ('50000000-0000-0000-0000-0000000000f1', '40000000-0000-0000-0000-0000000000f1', now(), '127.0.0.1');
-- F1 と F2 の登録の知らせは、送ってある。
insert into public.sent_notifications (id, kind, recipient_admin_id, second_factor_id) values
  ('30000000-0000-0000-0000-0000000000f1', 'second_factor_registered', '00000000-0000-0000-0000-0000000000b2', '40000000-0000-0000-0000-0000000000f1'),
  ('30000000-0000-0000-0000-0000000000f2', 'second_factor_registered', '00000000-0000-0000-0000-0000000000b2', '40000000-0000-0000-0000-0000000000f2');

-- ログインの状態: スタッフのこの画面(b1。F1 で確かめた)、ほかの画面(b2。ログインを終えた)、ほかの画面のログインの途中(b3)。
-- 会員(d1)。オーナー(a1)。
insert into auth.sessions (id, user_id, aal, factor_id) values
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', 'aal2', '40000000-0000-0000-0000-0000000000f1'),
  ('10000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', 'aal2', '40000000-0000-0000-0000-0000000000f2'),
  ('10000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b1', 'aal1', null),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', 'aal1', null),
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'aal2', '40000000-0000-0000-0000-0000000000a1');
insert into auth.mfa_amr_claims (id, session_id, authentication_method, created_at, updated_at) values
  ('60000000-0000-0000-0000-0000000000b2', '10000000-0000-0000-0000-0000000000b2', 'totp', now(), now());
insert into auth.refresh_tokens (token, user_id, session_id, revoked, created_at, updated_at) values
  ('token-b2', '00000000-0000-0000-0000-0000000000b1', '10000000-0000-0000-0000-0000000000b2', false, now(), now());
insert into public.login_sessions (session_id, auth_user_id, second_factor_verified_at) values
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', now()),
  ('10000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', now()),
  ('10000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b1', null),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', null),
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', now());
insert into public.login_throttles (email_key, second_factor_failures, last_second_factor_failure_at) values
  ('\xb1', 3, now());

-- 確かめ直し(FR-251)。
select is(
  public.account_record_reauthentication('10000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b1', '\xb1'),
  false,
  'ログインの途中の画面では、確かめ直しを記録しない'
);
select is(
  public.account_record_reauthentication('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', '\xd1'),
  false,
  '2段階認証が要らない会員では、確かめ直しを記録しない'
);
select is(
  public.account_reauthentication_valid('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1'),
  false,
  '確かめ直す前は、追加を受け付けない'
);
select is(
  public.account_record_reauthentication('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', '\xb1'),
  true,
  'ログインを終えた画面では、確かめ直しを記録する'
);
select is(
  public.account_reauthentication_valid('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1'),
  true,
  '確かめ直したあとは、その画面で追加を受け付ける'
);
select is(
  public.account_reauthentication_valid('10000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1'),
  false,
  '確かめ直していない、ほかの画面では、追加を受け付けない'
);
select is(
  (select second_factor_failures from public.login_throttles where email_key = '\xb1'),
  0,
  '確かめ直しのコードが合うと、2段階目の数を0に戻す(AUTH-028)'
);
select is(
  (select count(*)::integer from public.login_sessions where auth_user_id = '00000000-0000-0000-0000-0000000000b1'),
  2,
  '確かめ直すと、ほかの画面のログインの途中の記録を消し、ログインを終えた画面の記録は残す'
);
update public.login_sessions set reauthenticated_at = now() - interval '11 minutes'
where session_id = '10000000-0000-0000-0000-0000000000b1';
select is(
  public.account_reauthentication_valid('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1'),
  false,
  '確かめ直しから10分を過ぎたら、追加を受け付けない'
);

-- 追加を終える(FR-226、FR-228)。
update public.login_sessions set reauthenticated_at = now()
where session_id = '10000000-0000-0000-0000-0000000000b1';
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at) values
  ('40000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000b1', 'staff 3', 'totp', 'verified', now(), now());
select is(
  (public.account_finish_second_factor_addition('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1')).status,
  'completed',
  '追加を終えると、completed を返す'
);
select is(
  (select count(*)::integer from public.sent_notifications
   where kind = 'second_factor_registered' and second_factor_id = '40000000-0000-0000-0000-0000000000f3'
     and recipient_admin_id = '00000000-0000-0000-0000-0000000000b2'),
  1,
  '追加した手段に、登録の知らせ(IF-089)を記録する'
);
select is(
  (select count(*)::integer from public.sent_notifications where kind = 'second_factor_registered'),
  3,
  'すでに知らせた手段には、二重に記録しない'
);
select is(
  public.account_reauthentication_valid('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1'),
  false,
  '追加を終えると、その確かめ直しは使えない'
);
select is(
  (public.account_finish_second_factor_addition('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1')).notification_ids,
  '{}'::uuid[],
  'もう一度呼んでも、知らせは記録しない'
);

-- 削除(FR-244、FR-250、FR-251)。スタッフの手段は F1、F2、F3。この画面(b1)は F1 で確かめた。
select is(
  (public.account_remove_second_factor('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1',
    '40000000-0000-0000-0000-0000000000f1', '\xb1')).status,
  'not_verified_with_remaining',
  'この画面が最後に確かめた手段は、消さない'
);
update auth.sessions set factor_id = null where id = '10000000-0000-0000-0000-0000000000b1';
select is(
  (public.account_remove_second_factor('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1',
    '40000000-0000-0000-0000-0000000000f2', '\xb1')).status,
  'not_verified_with_remaining',
  'この画面が最後に確かめた手段がないときは、消さない'
);
update auth.sessions set factor_id = '40000000-0000-0000-0000-0000000000a1' where id = '10000000-0000-0000-0000-0000000000b1';
select is(
  (public.account_remove_second_factor('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1',
    '40000000-0000-0000-0000-0000000000f2', '\xb1')).status,
  'not_verified_with_remaining',
  'この画面が最後に確かめた手段が、本人の確認済みの手段でないときは、消さない'
);
update auth.sessions set factor_id = '40000000-0000-0000-0000-0000000000f1' where id = '10000000-0000-0000-0000-0000000000b1';
select is(
  (public.account_remove_second_factor('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1',
    '40000000-0000-0000-0000-0000000000a1', '\xb1')).status,
  'not_found',
  'ほかの人の手段は、消さない'
);
select is(
  (public.account_remove_second_factor('10000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b1',
    '40000000-0000-0000-0000-0000000000f2', '\xb1')).status,
  'rejected',
  'ログインを終えていない画面では、消さない'
);

-- この画面で、F2 のコードで確かめ直し、F1 を消す。
update auth.sessions set factor_id = '40000000-0000-0000-0000-0000000000f2'
where id = '10000000-0000-0000-0000-0000000000b1';
insert into public.login_sessions (session_id, auth_user_id, second_factor_verified_at) values
  ('10000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b1', null)
on conflict (session_id) do nothing;
update public.login_throttles set second_factor_failures = 2, last_second_factor_failure_at = now() where email_key = '\xb1';
select is(
  (public.account_remove_second_factor('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1',
    '40000000-0000-0000-0000-0000000000f1', '\xb1')).status,
  'removed',
  '確認済みの手段が2つ以上あり、残す手段で確かめた画面では、手段を消す'
);
select is(
  (select count(*)::integer from auth.mfa_factors where id = '40000000-0000-0000-0000-0000000000f1'),
  0,
  '手段の行を消す'
);
select is(
  (select count(*)::integer from auth.mfa_challenges where factor_id = '40000000-0000-0000-0000-0000000000f1'),
  0,
  '消した手段の challenge も消える'
);
select is(
  (select array_agg(id order by id) from auth.sessions where user_id = '00000000-0000-0000-0000-0000000000b1'),
  array['10000000-0000-0000-0000-0000000000b1']::uuid[],
  '消した画面を除き、その人の Supabase の認証のログインの状態を消す(FR-250)'
);
select is(
  (select array_agg(session_id order by session_id) from public.login_sessions where auth_user_id = '00000000-0000-0000-0000-0000000000b1'),
  array['10000000-0000-0000-0000-0000000000b1']::uuid[],
  '消した画面を除き、その人のサイトのログインの状態の記録を消す(AUTH-031)'
);
select is(
  (select count(*)::integer from auth.refresh_tokens where session_id = '10000000-0000-0000-0000-0000000000b2')
  + (select count(*)::integer from auth.mfa_amr_claims where session_id = '10000000-0000-0000-0000-0000000000b2'),
  0,
  '消したログインの状態のリフレッシュトークンと amr_claims も消える'
);
select is(
  (select count(*)::integer from auth.sessions where id = '10000000-0000-0000-0000-0000000000a1')
  + (select count(*)::integer from public.login_sessions where session_id = '10000000-0000-0000-0000-0000000000a1'),
  2,
  'ほかの人のログインの状態は消さない'
);
select is(
  (select recipient_admin_id::text || ':' || second_factor_id::text from public.sent_notifications
   where kind = 'second_factor_removed'),
  '00000000-0000-0000-0000-0000000000b2:40000000-0000-0000-0000-0000000000f1',
  '同じ書き込みで、削除の知らせ(IF-089)を記録する'
);
select is(
  (select second_factor_failures from public.login_throttles where email_key = '\xb1'),
  0,
  '手段を消すと、2段階目の数を0に戻す(AUTH-028)'
);

-- 残りは F2、F3。F3 を消すと、F2 だけになる。F2 は消せない(FR-244)。
select is(
  (public.account_remove_second_factor('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1',
    '40000000-0000-0000-0000-0000000000f3', '\xb1')).status,
  'removed',
  '2つ残っているときは、1つを消せる'
);
update auth.sessions set factor_id = null where id = '10000000-0000-0000-0000-0000000000b1';
select is(
  (public.account_remove_second_factor('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1',
    '40000000-0000-0000-0000-0000000000f2', '\xb1')).status,
  'last_factor',
  '確認済みの手段が1つだけのときは、消さない(FR-244)'
);
select is(
  (select count(*)::integer from auth.mfa_factors where user_id = '00000000-0000-0000-0000-0000000000b1'),
  1,
  '最後の手段は残る'
);
select is(
  (select count(*)::integer from public.sent_notifications where kind = 'second_factor_removed'),
  2,
  '消さなかったときは、削除の知らせを記録しない'
);

-- 知らせの決まり: 削除の知らせは、手段の ID がなければ記録できず、同じ手段に二重に記録できない。
select throws_ok(
  $$insert into public.sent_notifications (id, kind, recipient_admin_id) values
    (gen_random_uuid(), 'second_factor_removed', '00000000-0000-0000-0000-0000000000b2')$$,
  '23514',
  null,
  '削除の知らせは、手段の ID がなければ記録できない'
);
select throws_ok(
  $$insert into public.sent_notifications (id, kind, recipient_admin_id, second_factor_id) values
    (gen_random_uuid(), 'second_factor_removed', '00000000-0000-0000-0000-0000000000b2', '40000000-0000-0000-0000-0000000000f1')$$,
  '23505',
  null,
  '同じ手段に、削除の知らせを二重に記録できない'
);

select * from finish();
rollback;
