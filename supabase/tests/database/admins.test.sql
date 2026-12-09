-- 管理者の入口と、最初のオーナー(Issue #234)の表と関数を確かめる。
-- ログインしている人の求めは、立場を authenticated にし、アクセストークンの中身(request.jwt.claims)を置いて確かめる。
begin;
select plan(59);

-- 表と関数の権限(AUTH-039〜AUTH-041、TST-036)。
select ok(
  (select relrowsecurity from pg_class where oid = 'public.admins'::regclass),
  '管理者の表は、RLS が有効'
);
select ok(
  not has_table_privilege('anon', 'public.admins', 'select, insert, update, delete'),
  '管理者の表は、anon から届かない'
);
select ok(
  has_table_privilege('authenticated', 'public.admins', 'select')
  and not has_table_privilege('authenticated', 'public.admins', 'insert, update, delete'),
  '管理者の表は、authenticated が読めるだけ'
);
select ok(
  has_table_privilege('service_role', 'public.admins', 'select, insert')
  and not has_table_privilege('service_role', 'public.admins', 'update, delete'),
  'service_role は、管理者の表を読み、足せる(変えられず、消せない)'
);

select ok(
  bool_and(
    has_function_privilege('service_role', f, 'execute')
    and not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('authenticated', f, 'execute')
  ),
  'ログインしている人がいない処理の関数は、service_role だけが呼べる'
)
from unnest(array[
  'public.admin_find_account(uuid)',
  'public.admin_lock_active_account(uuid)',
  'public.admin_create_first_owner(uuid)',
  'public.account_record_admin_login(uuid, uuid)',
  'public.account_delete_expired_pending_logins(integer)',
  'public.account_active_account_kind(uuid)',
  'public.account_lock_active_account(uuid)',
  'public.notification_record_member_registration_refused(uuid, uuid)'
]::regprocedure[]) f;
select ok(
  bool_and(
    has_function_privilege('authenticated', f, 'execute')
    and not has_function_privilege('anon', f, 'execute')
  ),
  '求めのたびの確かめの関数は、authenticated が呼べ、anon は呼べない'
)
from unnest(array[
  'private.account_current_admin_id()',
  'public.account_current_login_status()'
]::regprocedure[]) f;
select ok(
  not has_function_privilege('anon', 'public.account_requires_second_factor(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.account_requires_second_factor(uuid)', 'execute')
  and not has_function_privilege('service_role', 'public.account_requires_second_factor(uuid)', 'execute'),
  '2段階認証が要るかを決める関数は、データの口から呼べない(ほかの関数の中で使う)'
);

-- 用意: オーナー O、スタッフ S、外したスタッフ R、会員 M、確認を待っている申し込み P。
delete from public.login_throttles;
delete from public.login_sessions;
delete from public.sent_notifications;
delete from public.expiring_links;
delete from public.members;
delete from public.admins;
delete from auth.users;

insert into auth.users (id, email, created_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.com', now() - interval '2 hours'),
  ('00000000-0000-0000-0000-0000000000b1', 'staff@example.com', now() - interval '2 hours'),
  ('00000000-0000-0000-0000-0000000000c1', 'removed@example.com', now() - interval '2 hours'),
  ('00000000-0000-0000-0000-0000000000d1', 'member@example.com', now() - interval '2 hours'),
  ('00000000-0000-0000-0000-0000000000e1', 'pending@example.com', now() - interval '2 hours'),
  ('00000000-0000-0000-0000-0000000000f1', 'second-owner@example.com', now());

-- 最初のオーナー(FR-167)。オーナーがいないときだけ作れる。
select is(
  public.admin_create_first_owner('00000000-0000-0000-0000-0000000000a1'),
  'created',
  'オーナーがいないときは、最初のオーナーを作る'
);
select is(
  (select role from public.admins where auth_user_id = '00000000-0000-0000-0000-0000000000a1'),
  'owner',
  '作った管理者は、オーナーである'
);
select is(
  public.admin_create_first_owner('00000000-0000-0000-0000-0000000000f1'),
  'owner_exists',
  'オーナーがいるときは、作らない'
);
select is(
  (select count(*)::integer from public.admins),
  1,
  'オーナーがいるときは、管理者の行は増えない'
);
select throws_ok(
  $$ insert into public.admins (auth_user_id, role) values ('00000000-0000-0000-0000-0000000000f1', 'owner') $$,
  '23505',
  null,
  'オーナーは、2人にできない(関数を通さない書き込みでも)'
);

insert into public.admins (id, auth_user_id, role, removed_at) values
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', 'staff', null),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c1', 'staff', now());
insert into public.members (id, auth_user_id, terms_agreed_at) values
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d1', now());

select throws_ok(
  $$ insert into public.admins (auth_user_id, role, removed_at) values ('00000000-0000-0000-0000-0000000000a1', 'owner', now()) $$,
  '23514',
  null,
  'オーナーは、外した状態にできない'
);

-- 会員と管理者の両方が、同じアカウントを指すことはない(AUTH-011)。
select throws_ok(
  $$ insert into public.members (auth_user_id, terms_agreed_at) values ('00000000-0000-0000-0000-0000000000b1', now()) $$,
  '23514',
  null,
  '管理者のアカウントを指す会員は、作れない'
);
select throws_ok(
  $$ insert into public.admins (auth_user_id, role) values ('00000000-0000-0000-0000-0000000000d1', 'staff') $$,
  '23514',
  null,
  '会員のアカウントを指す管理者は、作れない'
);

-- 2段階認証が要るのは、外されていない管理者である(AUTH-013)。会員には、まだ要らない(生産者の役割は、生産者の登録の Issue で足す)。
select ok(
  public.account_requires_second_factor('00000000-0000-0000-0000-0000000000a1')
  and public.account_requires_second_factor('00000000-0000-0000-0000-0000000000b1'),
  'オーナーとスタッフには、2段階認証が要る'
);
select ok(
  not public.account_requires_second_factor('00000000-0000-0000-0000-0000000000c1')
  and not public.account_requires_second_factor('00000000-0000-0000-0000-0000000000d1')
  and not public.account_requires_second_factor('00000000-0000-0000-0000-0000000000e1'),
  '外したスタッフ、会員、確認を待っている申し込みには、要らない'
);

-- 2段階認証が要る人は、パスワードが合っても、ログインを終えていない(AUTH-023)。
-- 間違いの数は0に戻し、再設定のあとの印は残す(AUTH-026、AUTH-027)。
insert into public.login_throttles
  (email_key, password_failures, last_password_failure_at, reset_marker_hash, reset_marker_issued_at)
values ('\xb1', 10, now(), '\xee', now());
select is(
  public.account_record_login_success('\xb1', '00000000-0000-0000-0000-0000000000b1'),
  false,
  '管理者のパスワードが合ったときは、印を使えなくしない'
);
select ok(
  (select password_failures = 0 and reset_marker_hash = '\xee' and reset_marker_issued_at is not null
   from public.login_throttles where email_key = '\xb1'),
  '管理者のパスワードが合ったときは、間違いの数を0に戻し、印を残す'
);

-- 申し込まれたメールアドレスを分ける(FR-143)。
select results_eq(
  $$ select kind, auth_user_id, member_id, admin_id from public.account_find_registration_target('staff@example.com') $$,
  $$ values ('admin', '00000000-0000-0000-0000-0000000000b1'::uuid, null::uuid, '00000000-0000-0000-0000-0000000000b2'::uuid) $$,
  '管理者のメールアドレスは、admin と、管理者の id を返す'
);
select results_eq(
  $$ select kind from public.account_find_registration_target(' OWNER@Example.com ') $$,
  $$ values ('admin') $$,
  '管理者のメールアドレスも、前後の空白と大文字を除いて比べる'
);
select results_eq(
  $$ select kind, admin_id from public.account_find_registration_target('removed@example.com') $$,
  $$ values ('withdrawing', null::uuid) $$,
  '外したスタッフのアカウントが残っているときは、withdrawing を返す(AUTH-035、AUTH-038)'
);
select results_eq(
  $$ select kind, member_id, admin_id from public.account_find_registration_target('member@example.com') $$,
  $$ values ('member', '00000000-0000-0000-0000-0000000000d2'::uuid, null::uuid) $$,
  '会員のメールアドレスは、これまでどおり member を返す'
);

-- 消す申し込みを選ぶ(AUTH-019)。管理者を指しているアカウントは、作ってから1時間を過ぎても選ばない。
select results_eq(
  $$ select * from public.account_list_expired_applications(10) $$,
  $$ values ('00000000-0000-0000-0000-0000000000e1'::uuid) $$,
  '1時間を過ぎた申し込みだけを選び、管理者(外したスタッフを含む)と会員のアカウントは選ばない'
);

-- 管理者の入口のログイン(AUTH-012、AUTH-023、AUTH-029)。
insert into auth.sessions (id, user_id) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1'),
  ('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1'),
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1'),
  ('10000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1'),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1');

select is(
  public.account_record_admin_login('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1'),
  'recorded',
  '管理者のアカウントは、ログインの状態を記録する'
);
select is(
  (select second_factor_verified_at from public.login_sessions where session_id = '10000000-0000-0000-0000-0000000000a1'),
  null,
  '記録したログインの状態は、2段階目を終えていない(ログインの途中)'
);
select is(
  public.account_record_admin_login('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1'),
  'rejected',
  '会員のアカウントは、管理者の入口からログインできない'
);
select is(
  public.account_record_login('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1'),
  'rejected',
  '管理者のアカウントは、会員の入口からログインできない'
);
select is(
  public.account_record_admin_login('10000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1'),
  'rejected',
  '外したスタッフは、ログインできない'
);
select is(
  public.account_record_admin_login('10000000-0000-0000-0000-0000000000ff', '00000000-0000-0000-0000-0000000000b1'),
  'rejected',
  'Supabase の認証のログインの状態がないときは、記録しない'
);
select is(
  (select count(*)::integer from public.login_sessions),
  1,
  '受け付けなかったログインは、記録しない'
);

-- 用意: スタッフの、2段階目を終えたログインの状態と、1時間を過ぎたログインの途中。会員の、1時間を過ぎたログインの状態。
insert into public.login_sessions (session_id, auth_user_id, second_factor_verified_at, created_at) values
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', now(), now() - interval '2 hours'),
  ('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', null, now() - interval '61 minutes'),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', null, now() - interval '2 hours');

-- 求めのたびの確かめ(AUTH-030)と、管理者の表の行ごとの決まり(AUTH-040)。
set local role authenticated;

-- ログインの途中のオーナー。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';
select is(private.account_current_admin_id(), null, 'ログインの途中の管理者は、管理者として受け付けない');
select is(
  (select row(status, account_kind)::text from public.account_current_login_status()),
  '(second_factor_required,admin)',
  'ログインの途中で1時間たっていないときは、second_factor_required と admin を返す'
);
select is((select count(*)::integer from public.admins), 0, 'ログインの途中の管理者は、管理者の表を読めない');

-- 1時間を過ぎたログインの途中のオーナー。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000a2", "role": "authenticated"}';
select is(
  (public.account_current_login_status()).status,
  null,
  'パスワードを確かめてから1時間を過ぎたログインの途中は、受け付けない(AUTH-023)'
);

-- 2段階目を終えたスタッフの、2段階目の前のアクセストークン(aal1)。2段階目を終えたあとのトークン(aal2)だけを受け付ける(AUTH-030)。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000b1", "session_id": "10000000-0000-0000-0000-0000000000b1", "role": "authenticated", "aal": "aal1"}';
select is(private.account_current_admin_id(), null, '2段階目の前のアクセストークン(aal1)では、管理者として受け付けない');

-- 2段階目を終えたスタッフ。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000b1", "session_id": "10000000-0000-0000-0000-0000000000b1", "role": "authenticated", "aal": "aal2"}';
select is(
  private.account_current_admin_id(),
  '00000000-0000-0000-0000-0000000000b2'::uuid,
  '2段階目を終えた管理者は、管理者として受け付ける'
);
select is(
  (select row(status, account_kind)::text from public.account_current_login_status()),
  '(signed_in,admin)',
  '2段階目を終えた管理者は、signed_in と admin を返す'
);
select is((select count(*)::integer from public.admins), 3, '2段階目を終えた管理者は、管理者の表を読める');
select is(public.account_current_member_id(), null, '管理者は、会員として受け付けない');

-- アクセストークンの人と、ログインの状態のアカウントが違う。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000b1", "role": "authenticated", "aal": "aal2"}';
select is(private.account_current_admin_id(), null, 'ほかの人のログインの状態は、受け付けない');

-- 会員。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000d1", "session_id": "10000000-0000-0000-0000-0000000000d1", "role": "authenticated"}';
select is(private.account_current_admin_id(), null, '会員は、管理者として受け付けない');
select is(
  (select row(status, account_kind)::text from public.account_current_login_status()),
  '(signed_in,member)',
  '2段階認証が要らない会員は、signed_in と member を返す'
);
select is((select count(*)::integer from public.admins), 0, '会員は、管理者の表を読めない');
select throws_ok(
  $$ insert into public.admins (auth_user_id, role) values ('00000000-0000-0000-0000-0000000000f1', 'staff') $$,
  '42501',
  null,
  'authenticated は、管理者の表に書けない'
);

reset role;

-- 期限を過ぎたログインの途中を消す(AUTH-023、AUTH-031)。
select is(public.account_delete_expired_pending_logins(10), 1, '1時間を過ぎた、管理者のログインの途中だけを消す');
select is(
  (select array_agg(session_id order by session_id) from public.login_sessions),
  array[
    '10000000-0000-0000-0000-0000000000a1',
    '10000000-0000-0000-0000-0000000000b1',
    '10000000-0000-0000-0000-0000000000d1'
  ]::uuid[],
  '1時間たっていないログインの途中、2段階目を終えたログインの状態、会員のログインの状態は、残る'
);
select is(
  (select count(*)::integer from auth.sessions where id = '10000000-0000-0000-0000-0000000000a2'),
  0,
  'Supabase の認証のログインの状態も、終わらせる'
);

-- 管理者のパスワードの再設定(FR-149)。
select is(
  public.account_active_account_kind('00000000-0000-0000-0000-0000000000b1'),
  'admin',
  '外されていない管理者の種類は、admin'
);
select ok(
  public.account_active_account_kind('00000000-0000-0000-0000-0000000000c1') is null
  and public.account_active_account_kind('00000000-0000-0000-0000-0000000000e1') is null,
  '外したスタッフと、確認を待っている申し込みは、種類がない'
);
select is(
  public.account_record_password_reset(
    '00000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-0000000000b1', '\xb1',
    now() + interval '1 hour', '30000000-0000-0000-0000-0000000000b1'
  ),
  true,
  '管理者は、パスワードの再設定を申し込める'
);
select is(
  public.account_record_password_reset(
    '00000000-0000-0000-0000-0000000000c1', '20000000-0000-0000-0000-0000000000c1', '\xc1',
    now() + interval '1 hour', '30000000-0000-0000-0000-0000000000c1'
  ),
  false,
  '外したスタッフは、パスワードの再設定を申し込めない'
);
select is(public.account_check_password_reset_link('\xb1'), 'usable', '管理者の再設定のリンクは、使える');
select is(
  public.account_claim_password_reset('\xb1'),
  row('claimed', '00000000-0000-0000-0000-0000000000b1'::uuid, 'staff@example.com', 'admin')::public.account_password_reset_claim,
  '管理者のリンクを使うと、アカウントの種類 admin を返す'
);
select is(
  (select count(*)::integer from public.login_sessions where auth_user_id = '00000000-0000-0000-0000-0000000000b1'),
  0,
  '管理者のリンクを使うと、その管理者のログインの状態を、すべて終わらせる(FR-246)'
);

-- 会員に登録できない知らせ(IF-085)。宛先は、管理者である。
select lives_ok(
  $$ select public.notification_record_member_registration_refused('30000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000b2') $$,
  '会員に登録できない知らせを、管理者を宛先にして記録できる'
);
select results_eq(
  $$ select kind, recipient_admin_id, sent_at from public.sent_notifications where id = '30000000-0000-0000-0000-0000000000f1' $$,
  $$ values ('member_registration_refused', '00000000-0000-0000-0000-0000000000b2'::uuid, null::timestamptz) $$,
  '記録した知らせは、送る前のものである(IF-105)'
);
select throws_ok(
  $$ insert into public.sent_notifications (id, kind, recipient_member_id) values ('30000000-0000-0000-0000-0000000000f2', 'member_registration_refused', '00000000-0000-0000-0000-0000000000d2') $$,
  '23514',
  null,
  '会員に登録できない知らせの宛先は、管理者だけである'
);
select throws_ok(
  $$ insert into public.sent_notifications (id, kind, recipient_admin_id, recipient_member_id) values ('30000000-0000-0000-0000-0000000000f3', 'member_registration_refused', '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000d2') $$,
  '23514',
  null,
  '知らせの宛先は、1つだけである'
);

select * from finish();
rollback;
