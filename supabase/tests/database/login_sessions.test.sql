-- ログインとログアウト(Issue #232)の表と関数を確かめる。
-- ログインしている人の求めは、立場を authenticated にし、アクセストークンの中身(request.jwt.claims)を置いて確かめる。
begin;
select plan(31);

-- 表と関数の権限(AUTH-039〜AUTH-041、TST-036)。
select ok(
  (select relrowsecurity from pg_class where oid = 'public.login_sessions'::regclass),
  'ログインの状態の表は、RLS が有効'
);
select ok(
  not has_table_privilege('anon', 'public.login_sessions', 'select, insert, update, delete')
  and not has_table_privilege('authenticated', 'public.login_sessions', 'select, insert, update, delete'),
  'ログインの状態の表は、anon と authenticated から届かない'
);
select ok(
  has_table_privilege('service_role', 'public.login_sessions', 'select, insert, delete')
  and not has_table_privilege('service_role', 'public.login_sessions', 'update'),
  'service_role は、ログインの状態の表を読み、足し、消せる(変えられない)'
);
select ok(
  has_function_privilege('service_role', 'public.account_record_login(uuid, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.account_record_login(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.account_record_login(uuid, uuid)', 'execute'),
  'ログインの状態を記録する関数は、service_role だけが呼べる'
);
select ok(
  has_function_privilege('authenticated', 'public.account_current_member_id()', 'execute')
  and not has_function_privilege('anon', 'public.account_current_member_id()', 'execute'),
  '求めのたびの確かめの関数は、authenticated が呼べ、anon は呼べない'
);
select ok(
  has_function_privilege('authenticated', 'public.account_end_current_login()', 'execute')
  and not has_function_privilege('anon', 'public.account_end_current_login()', 'execute'),
  'ログアウトの関数は、authenticated が呼べ、anon は呼べない'
);
select ok(
  has_table_privilege('authenticated', 'public.members', 'select')
  and not has_table_privilege('authenticated', 'public.members', 'insert, update, delete')
  and not has_table_privilege('anon', 'public.members', 'select, insert, update, delete'),
  '会員の表は、authenticated が読めるだけで、anon からは届かない'
);

-- 用意: 会員 A、会員 B、確認を待っている申し込み P、退会の書き込みのあとアカウントを消す前の会員 W。
delete from public.login_sessions;
delete from public.sent_notifications;
delete from public.expiring_links;
delete from public.members;
delete from auth.users;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.com'),
  ('00000000-0000-0000-0000-0000000000b1', 'b@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'pending@example.com'),
  ('00000000-0000-0000-0000-0000000000d1', 'withdrawing@example.com');

insert into public.members (id, auth_user_id, terms_agreed_at, withdrawn_at) values
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', now(), null),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', now(), null),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d1', now(), now());

-- Supabase の認証のログインの状態。サイトは、ここにあるログインの状態だけを記録する。
insert into auth.sessions (id, user_id) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1'),
  ('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1'),
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1'),
  ('10000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1'),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1');

-- ログインの状態を記録する(AUTH-029)。会員を指していないアカウントと、退会した会員には、記録しない(AUTH-012、AUTH-019)。
select is(
  public.account_record_login('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1'),
  'recorded',
  '会員のアカウントは、ログインの状態を記録する'
);
select is(
  public.account_record_login('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1'),
  'recorded',
  '同じ会員の、ほかの画面のログインの状態も記録する'
);
select is(
  public.account_record_login('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1'),
  'recorded',
  '会員 B のログインの状態を記録する'
);
select is(
  public.account_record_login('10000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1'),
  'rejected',
  '確認を待っている申し込みは、記録しない'
);
select is(
  public.account_record_login('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1'),
  'rejected',
  '退会した会員は、記録しない'
);
select is(
  public.account_record_login('10000000-0000-0000-0000-0000000000a9', '00000000-0000-0000-0000-0000000000a1'),
  'rejected',
  'Supabase の認証にないログインの状態は、記録しない(FR-246)'
);
select is(
  public.account_record_login('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1'),
  'rejected',
  'ほかの人の、Supabase の認証のログインの状態は、記録しない'
);
select is(
  (select count(*)::integer from public.login_sessions),
  3,
  '記録したのは、会員 A の2つと、会員 B の1つだけ'
);

-- 求めのたびの確かめ(AUTH-030)と、会員の表の行ごとの決まり(AUTH-040)。
set local role authenticated;

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';
select is(
  public.account_current_member_id(),
  '00000000-0000-0000-0000-0000000000a2'::uuid,
  '記録にあるログインの状態は、その会員を返す'
);
select results_eq(
  'select id from public.members',
  $$values ('00000000-0000-0000-0000-0000000000a2'::uuid)$$,
  '会員の表は、自分の行だけが読める'
);
select throws_ok(
  'select * from public.login_sessions',
  '42501',
  null,
  'ログインの状態の表は、直接は読めない'
);

-- 記録にないログインの状態(ログアウトしたもの、サイトが受け付けていないもの)。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000ff", "role": "authenticated"}';
select is(
  public.account_current_member_id(),
  null,
  '記録にないログインの状態は、受け付けない'
);
select is_empty(
  'select id from public.members',
  '記録にないログインの状態では、会員の表が読めない'
);

-- アクセストークンの人と、記録のアカウントが違う。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000b1", "session_id": "10000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';
select is(
  public.account_current_member_id(),
  null,
  'ほかの人のログインの状態の ID では、受け付けない'
);

-- session_id のないアクセストークン。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';
select is(
  public.account_current_member_id(),
  null,
  'session_id のないアクセストークンは、受け付けない'
);

-- 確認を待っている申し込みのアカウントの、Supabase の認証のログインの状態(サイトは記録していない)。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000c1", "session_id": "10000000-0000-0000-0000-0000000000c1", "role": "authenticated"}';
select is(
  public.account_current_member_id(),
  null,
  '確認を待っている申し込みは、受け付けない'
);

-- ログアウト(AUTH-031)。操作をした画面の記録だけを消す。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';
select lives_ok(
  'select public.account_end_current_login()',
  'ログアウトの関数を呼べる'
);
select is(
  public.account_current_member_id(),
  null,
  'ログアウトした画面のログインの状態は、受け付けない'
);

set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000a2", "role": "authenticated"}';
select is(
  public.account_current_member_id(),
  '00000000-0000-0000-0000-0000000000a2'::uuid,
  '同じ会員の、ほかの画面のログインの状態は、残る'
);

-- ほかの人の画面の記録は、消せない。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000b1", "role": "authenticated"}';
select lives_ok(
  'select public.account_end_current_login()',
  'ほかの人のログインの状態の ID で、ログアウトの関数を呼ぶ'
);

reset role;
select is(
  (select array_agg(session_id order by session_id) from public.login_sessions),
  array['10000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-0000000000b1']::uuid[],
  'ログアウトで消えたのは、操作をした画面の記録だけ'
);

-- ログインのあとに退会した会員は、受け付けない(AUTH-030 の (2))。
update public.members set withdrawn_at = now()
where id = '00000000-0000-0000-0000-0000000000b2';

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000b1", "session_id": "10000000-0000-0000-0000-0000000000b1", "role": "authenticated"}';
select is(
  public.account_current_member_id(),
  null,
  'ログインのあとに退会した会員は、受け付けない'
);
select is_empty(
  'select id from public.members',
  'ログインのあとに退会した会員は、会員の表が読めない'
);

-- アカウントを消すと、そのアカウントのログインの状態も消える。
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-0000000000b1';
select is(
  (select count(*)::integer from public.login_sessions where auth_user_id = '00000000-0000-0000-0000-0000000000b1'),
  0,
  'アカウントを消すと、ログインの状態の記録も消える'
);

select * from finish();
rollback;
