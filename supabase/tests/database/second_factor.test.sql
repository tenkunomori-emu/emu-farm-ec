-- 2段階認証(Issue #248)の表と関数を確かめる。
-- Supabase の認証の手段(auth.mfa_factors)とログインの状態の aal(auth.sessions)は、行を直接作って確かめる。
-- ログインしている人の求めは、立場を authenticated にし、アクセストークンの中身(request.jwt.claims)を置いて確かめる。
begin;
select plan(41);

-- 表と関数の権限(AUTH-039〜AUTH-041、TST-036)。
select ok(
  bool_and(
    has_function_privilege('service_role', f, 'execute')
    and not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('authenticated', f, 'execute')
  ),
  '2段階認証の関数は、service_role だけが呼べる'
)
from unnest(array[
  'public.account_verified_factor_count(uuid)',
  'public.account_record_second_factor_link(uuid, uuid, uuid, bytea, timestamptz, uuid)',
  'public.account_check_second_factor_link(bytea)',
  'public.account_second_factor_allowed(bytea)',
  'public.account_record_second_factor_failure(bytea)',
  'public.account_complete_second_factor(uuid, uuid, bytea, bytea)'
]::regprocedure[]) f;
select ok(
  has_function_privilege('authenticated', 'public.account_current_login_status()', 'execute')
  and not has_function_privilege('anon', 'public.account_current_login_status()', 'execute'),
  'ログインの状態を返す関数は、authenticated が呼べ、anon は呼べない'
);
select ok(
  not has_function_privilege('anon', 'public.account_login_is_complete(uuid, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.account_login_is_complete(uuid, timestamptz)', 'execute')
  and not has_function_privilege('service_role', 'public.account_login_is_complete(uuid, timestamptz)', 'execute'),
  'ログインを終えたかを決める関数は、データの口から呼べない(ほかの関数の中で使う)'
);

-- 用意: オーナー O、スタッフ S(手段を登録済み)、会員 M。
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
  ('40000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', 'staff 1', 'totp', 'verified', now(), now()),
  ('40000000-0000-0000-0000-0000000000a9', '00000000-0000-0000-0000-0000000000a1', 'owner 1', 'totp', 'unverified', now(), now());

-- ログインの状態: オーナーのログインの途中2つ(a1、a2)と、1時間を過ぎたログインの途中(a3)。スタッフのログインの途中(b1)。会員(d1)。
insert into auth.sessions (id, user_id, aal) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'aal1'),
  ('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'aal1'),
  ('10000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a1', 'aal1'),
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', 'aal1'),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', 'aal1');
insert into public.login_sessions (session_id, auth_user_id, created_at) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', now()),
  ('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', now()),
  ('10000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a1', now() - interval '61 minutes'),
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', now()),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', now());

-- 確認済みの手段の数(FR-236)。未確認の手段は数えない。
select is(public.account_verified_factor_count('00000000-0000-0000-0000-0000000000a1'), 0, '未確認の手段だけの人は、0 を返す');
select is(public.account_verified_factor_count('00000000-0000-0000-0000-0000000000b1'), 1, '確認済みの手段を数える');

-- 手段を登録するためのリンク(FR-248、FR-249)。
select is(
  public.account_record_second_factor_link(
    '10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    '20000000-0000-0000-0000-0000000000a1', '\xa1', now() + interval '1 hour', '30000000-0000-0000-0000-0000000000a1'),
  true,
  '手段のない管理者のログインの途中では、リンクを記録する'
);
select is(
  (select kind || ':' || recipient_link_id::text from public.sent_notifications where id = '30000000-0000-0000-0000-0000000000a1'),
  'second_factor_enrollment:20000000-0000-0000-0000-0000000000a1',
  'リンクと同じ書き込みで、手段を登録するためのリンクの知らせ(IF-088)を記録する'
);
select is(
  public.account_record_second_factor_link(
    '10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1',
    '20000000-0000-0000-0000-0000000000a2', '\xa2', now() + interval '1 hour', '30000000-0000-0000-0000-0000000000a2'),
  true,
  'もう一度パスワードを確かめると、新しいリンクを記録する'
);
select is(
  public.account_check_second_factor_link('\xa1')::text,
  '(used,)',
  '新しいリンクを記録すると、前のリンクは使えない(FR-249)'
);
select is(
  public.account_check_second_factor_link('\xa2')::text,
  '(usable,00000000-0000-0000-0000-0000000000a1)',
  '新しいリンクは、使える状態で、指すアカウントを返す'
);
select is(
  public.account_record_second_factor_link(
    '10000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a1',
    '20000000-0000-0000-0000-0000000000a3', '\xa3', now() + interval '1 hour', '30000000-0000-0000-0000-0000000000a3'),
  false,
  '1時間を過ぎたログインの途中では、リンクを記録しない'
);
select is(
  public.account_record_second_factor_link(
    '10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1',
    '20000000-0000-0000-0000-0000000000b1', '\xb1', now() + interval '1 hour', '30000000-0000-0000-0000-0000000000b1'),
  false,
  '確認済みの手段がある人には、リンクを記録しない'
);
select is(
  public.account_record_second_factor_link(
    '10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1',
    '20000000-0000-0000-0000-0000000000d1', '\xd1', now() + interval '1 hour', '30000000-0000-0000-0000-0000000000d1'),
  false,
  '2段階認証が要らない会員には、リンクを記録しない'
);
select is(
  public.account_check_second_factor_link('\xff')::text,
  '(not_found,)',
  'ないリンクは、not_found を返す'
);
update public.expiring_links set created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour'
where id = '20000000-0000-0000-0000-0000000000a2';
select is(
  public.account_check_second_factor_link('\xa2')::text,
  '(expired,)',
  '期限を過ぎたリンクは、expired を返す'
);
update public.expiring_links set created_at = now(), expires_at = now() + interval '1 hour'
where id = '20000000-0000-0000-0000-0000000000a2';

-- 2段階目のコードの間違い(AUTH-025、AUTH-028)。記録がない人も数える。
select is(public.account_second_factor_allowed('\x01'), true, '記録がないときは、受け付ける');
select public.account_record_second_factor_failure('\x01') from generate_series(1, 9);
select is(public.account_second_factor_allowed('\x01'), true, '9回の間違いでは、まだ受け付ける');
select public.account_record_second_factor_failure('\x01');
select is(public.account_second_factor_allowed('\x01'), false, '10回続けて間違えると、受け付けない');
select is(
  public.account_delete_idle_login_throttles(10),
  0,
  'パスワードの数が0でも、2段階目の間違いを数えている記録は、消さない'
);
update public.login_throttles set last_second_factor_failure_at = now() - interval '31 minutes' where email_key = '\x01';
select is(public.account_second_factor_allowed('\x01'), true, '最後の間違いから30分たつと、受け付ける');
select public.account_record_second_factor_failure('\x01');
select is(
  (select second_factor_failures from public.login_throttles where email_key = '\x01'),
  1,
  '最後の間違いから30分たったあとの間違いは、1回目として数える'
);
select is(
  (select password_failures from public.login_throttles where email_key = '\x01'),
  0,
  '2段階目の間違いは、パスワードの間違いの数を変えない'
);

-- パスワードの再設定を終えると、2段階目の数も0に戻る(AUTH-028)。
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'reset@example.com');
insert into public.login_throttles (email_key, second_factor_failures, last_second_factor_failure_at)
values ('\xf1', 10, now());
select public.account_finish_password_reset('00000000-0000-0000-0000-0000000000f1', '\xf1', '\xee');
select ok(
  (select second_factor_failures = 0 and last_second_factor_failure_at is null
   from public.login_throttles where email_key = '\xf1'),
  'パスワードの再設定を終えると、2段階目の間違いの数を0に戻す'
);

-- 2段階目を終える(AUTH-029)。
-- オーナーのログインの途中 a1 で、手段を登録した(Supabase の認証が手段を確かめ、ログインの状態を aal2 にした)とする。
insert into public.login_throttles
  (email_key, second_factor_failures, last_second_factor_failure_at, reset_marker_hash, reset_marker_issued_at)
values ('\xa0', 3, now(), '\xee', now());

select is(
  (public.account_complete_second_factor(
    '10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '\xa0', '\xa2')).status,
  'rejected',
  'Supabase の認証のログインの状態が aal2 でないときは、終えない'
);
update auth.mfa_factors set status = 'verified' where id = '40000000-0000-0000-0000-0000000000a9';
update auth.sessions set aal = 'aal2' where id = '10000000-0000-0000-0000-0000000000a1';
-- Supabase の認証は、コードが合うと、aal2 でないログインの状態を消す。
delete from auth.sessions where id in ('10000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-0000000000a3');
-- オーナーの、2段階目を終えたほかの端末のログインの状態(a4)。
insert into auth.sessions (id, user_id, aal) values
  ('10000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-0000000000a1', 'aal2');
insert into public.login_sessions (session_id, auth_user_id, second_factor_verified_at) values
  ('10000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-0000000000a1', now());

select is(
  (public.account_complete_second_factor(
    '10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '\xa0', '\xa2')).status,
  'completed',
  'aal2 のログインの途中は、2段階目を終える'
);
select isnt(
  (select second_factor_verified_at from public.login_sessions where session_id = '10000000-0000-0000-0000-0000000000a1'),
  null,
  '2段階目を終えた日時を記録する'
);
select ok(
  (select second_factor_failures = 0 and last_second_factor_failure_at is null
     and reset_marker_hash is null and reset_marker_issued_at is null
   from public.login_throttles where email_key = '\xa0'),
  '2段階目の数を0に戻し、再設定のあとの印を使えなくする(AUTH-027、AUTH-028)'
);
select isnt(
  (select used_at from public.expiring_links where id = '20000000-0000-0000-0000-0000000000a2'),
  null,
  '手段の登録のリンクを、使ったことにする(FR-247)'
);
select is(
  (select array_agg(session_id order by session_id) from public.login_sessions
   where auth_user_id = '00000000-0000-0000-0000-0000000000a1'),
  array['10000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000a4']::uuid[],
  'ほかのログインの途中の記録は消し、2段階目を終えたほかの端末の記録は残す'
);
select is(
  (select recipient_admin_id::text || ':' || second_factor_id::text from public.sent_notifications
   where kind = 'second_factor_registered'),
  '00000000-0000-0000-0000-0000000000a2:40000000-0000-0000-0000-0000000000a9',
  '登録された手段に、登録の知らせ(IF-089)を、管理者を宛先にして記録する(FR-228)'
);
select is(
  (public.account_complete_second_factor(
    '10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '\xa0', '\xa2')).status,
  'completed',
  'すでに終えたログインの状態は、completed を返す'
);
select is(
  (select count(*)::integer from public.sent_notifications where kind = 'second_factor_registered'),
  1,
  '登録の知らせは、同じ手段に二重に記録しない'
);
select is(
  public.account_check_second_factor_link('\xa2')::text,
  '(used,)',
  '使ったリンクは、used を返す'
);

-- 登録の知らせの宛先は、会員か管理者のどちらか1つだけである(sent_notifications_recipient_check)。
select throws_ok(
  $$ insert into public.sent_notifications (id, kind, recipient_member_id, recipient_admin_id, second_factor_id)
     values (gen_random_uuid(), 'second_factor_registered', '00000000-0000-0000-0000-0000000000d2',
             '00000000-0000-0000-0000-0000000000a2', gen_random_uuid()) $$,
  '23514',
  null,
  '登録の知らせに、会員と管理者の両方を宛先にできない'
);

-- 手段の確認のあとに書き込みが失敗した人が、コードの確認で終えたときも、登録の知らせを記録する。
-- スタッフの手段 b1 は、知らせを記録しないまま確認済みになっているとする。
update auth.sessions set aal = 'aal2' where id = '10000000-0000-0000-0000-0000000000b1';
create temporary table completion on commit drop as
select * from public.account_complete_second_factor(
  '10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', '\xb0');
select is(
  (select status from completion),
  'completed',
  'リンクを渡さない、コードの確認でも、2段階目を終える'
);
select is(
  (select notification_ids from completion),
  (select array_agg(id) from public.sent_notifications where second_factor_id = '40000000-0000-0000-0000-0000000000b1'),
  '記録した登録の知らせの id を返す(応答のあとにすぐ送るため)'
);
select is(
  (select count(*)::integer from public.sent_notifications
   where kind = 'second_factor_registered' and second_factor_id = '40000000-0000-0000-0000-0000000000b1'),
  1,
  '登録の知らせを記録していなかった手段にも、記録する'
);

-- 2段階認証が要らない会員と、1時間を過ぎたログインの途中は、終えない。
update auth.sessions set aal = 'aal2' where id = '10000000-0000-0000-0000-0000000000d1';
select is(
  (public.account_complete_second_factor(
    '10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', '\xd0')).status,
  'rejected',
  '2段階認証が要らない会員は、終えない'
);
insert into auth.sessions (id, user_id, aal) values
  ('10000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', 'aal2');
insert into public.login_sessions (session_id, auth_user_id, created_at) values
  ('10000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', now() - interval '61 minutes');
select is(
  (public.account_complete_second_factor(
    '10000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', '\xb0')).status,
  'rejected',
  '1時間を過ぎたログインの途中は、終えない(AUTH-023)'
);

-- 求めのたびの確かめと、ログインの状態を返す関数の結果が食い違わない(AUTH-030)。
-- 「ログインを終えた」の条件は、account_login_is_complete の1か所で決める。
create temporary table checks (label text, claims text, signed_in boolean, current_id uuid) on commit drop;
grant all on checks to authenticated;
set local role authenticated;

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000a1", "role": "authenticated", "aal": "aal2"}';
insert into checks select 'admin aal2', '', (public.account_current_login_status()).status = 'signed_in', private.account_current_admin_id();
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000a1", "role": "authenticated", "aal": "aal1"}';
insert into checks select 'admin aal1', '', coalesce((public.account_current_login_status()).status = 'signed_in', false), private.account_current_admin_id();
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000d1", "session_id": "10000000-0000-0000-0000-0000000000d1", "role": "authenticated", "aal": "aal1"}';
insert into checks select 'member', '', (public.account_current_login_status()).status = 'signed_in', public.account_current_member_id();
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000b1", "session_id": "10000000-0000-0000-0000-0000000000b2", "role": "authenticated", "aal": "aal2"}';
insert into checks select 'expired pending', '', coalesce((public.account_current_login_status()).status = 'signed_in', false), private.account_current_admin_id();

select is(
  (select string_agg(label || '=' || signed_in::text, ',' order by label) from checks),
  'admin aal1=false,admin aal2=true,expired pending=false,member=true',
  'ログインの状態を返す関数は、aal2 の管理者と会員だけを signed_in にする'
);
select ok(
  (select bool_and(signed_in = (current_id is not null)) from checks),
  'signed_in のときだけ、求めのたびの確かめの関数が、会員か管理者の id を返す'
);

select * from finish();
rollback;
