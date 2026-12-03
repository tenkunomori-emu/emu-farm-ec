-- 会員の退会(Issue #265)の関数を確かめる。
-- 退会の書き込みは、Next.js のアプリが管理用の鍵(service_role)で呼ぶ。テストは、マイグレーションと同じ postgres で呼ぶ。
begin;
select plan(22);

-- 関数の権限(AUTH-039〜AUTH-041、TST-036)。
select ok(
  bool_and(
    has_function_privilege('service_role', f, 'execute')
    and not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('authenticated', f, 'execute')
  ),
  '退会の書き込みと、アカウントを消せていない会員を選ぶ関数は、service_role だけが呼べる'
)
from unnest(array[
  'public.account_withdraw_member(uuid, uuid, bytea)',
  'public.account_list_withdrawn_accounts(integer)'
]::regprocedure[]) f;
select ok(
  not has_function_privilege('anon', 'public.account_withdrawal_allowed(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.account_withdrawal_allowed(uuid)', 'execute')
  and not has_function_privilege('service_role', 'public.account_withdrawal_allowed(uuid)', 'execute'),
  '退会できるかを返す関数は、データの口から呼べない'
);

-- 用意: 退会する会員 A(ログインの状態が2つ)、ほかの会員 B。
delete from public.login_sessions;
delete from public.sent_notifications;
delete from public.expiring_links;
delete from public.member_addresses;
delete from public.login_throttles;
delete from public.members;
delete from auth.users;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.com'),
  ('00000000-0000-0000-0000-0000000000b1', 'b@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'c@example.com');

insert into public.members (id, auth_user_id, terms_agreed_at) values
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', now()),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', now()),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c1', now());

insert into auth.sessions (id, user_id) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1'),
  ('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1'),
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1'),
  -- 会員 C のログインの状態は、Supabase の認証にだけあり、サイトの記録にない(記録にないログインの状態)。
  ('10000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1');

select public.account_record_login('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1');
select public.account_record_login('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1');
select public.account_record_login('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1');

insert into public.member_addresses (
  id, member_id, recipient_name, postal_code, prefecture_code, address_line, phone, is_default
) values
  ('20000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2',
   '自宅', '0600001', 1, '札幌市中央区北1条西1', '0111234567', true),
  ('20000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a2',
   '実家', '9000001', 47, '那覇市1-1', '09012345678', false),
  ('20000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b2',
   '会員B', '1000001', 13, '千代田区千代田1-1', '0312345678', true);

insert into public.expiring_links (id, purpose, auth_user_id, token_hash, expires_at, used_at) values
  ('30000000-0000-0000-0000-0000000000a1', 'password_reset',
   '00000000-0000-0000-0000-0000000000a1', '\xa1', now() + interval '1 hour', null),
  ('30000000-0000-0000-0000-0000000000a2', 'second_factor_enrollment',
   '00000000-0000-0000-0000-0000000000a1', '\xa2', now() + interval '1 hour', null),
  ('30000000-0000-0000-0000-0000000000a3', 'password_reset',
   '00000000-0000-0000-0000-0000000000a1', '\xa3', now() + interval '1 hour', now()),
  ('30000000-0000-0000-0000-0000000000b1', 'password_reset',
   '00000000-0000-0000-0000-0000000000b1', '\xb1', now() + interval '1 hour', null);

insert into public.login_throttles (email_key, reset_marker_hash, reset_marker_issued_at) values
  ('\xa1', '\xa9', now()),
  ('\xb1', '\xb9', now());

-- この画面がログインを終えていないときは、書き込まない(SYS-018)。
select is(
  public.account_withdraw_member(
    '10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', '\xa1'
  ),
  'rejected',
  'ほかの人のログインの状態では、rejected'
);
select is(
  public.account_withdraw_member(
    '10000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1', '\xc1'
  ),
  'rejected',
  'サイトの記録にないログインの状態では、rejected'
);
select is(
  public.account_withdraw_member(
    '10000000-0000-0000-0000-0000000000ff', '00000000-0000-0000-0000-0000000000a1', '\xa1'
  ),
  'rejected',
  'ないログインの状態では、rejected'
);
select is(
  (select withdrawn_at from public.members where id = '00000000-0000-0000-0000-0000000000a2'),
  null,
  'rejected のときは、退会しない'
);

-- 退会(FR-157)。
select ok(
  public.account_withdrawal_allowed('00000000-0000-0000-0000-0000000000a2'),
  '生産者の役割を持たない会員は、退会できる(FR-157)'
);
select is(
  public.account_withdraw_member(
    '10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '\xa1'
  ),
  'withdrawn',
  'ログインを終えた画面から、退会できる'
);
select isnt(
  (select withdrawn_at from public.members where id = '00000000-0000-0000-0000-0000000000a2'),
  null,
  '退会した日時が入る'
);
select is(
  (select auth_user_id from public.members where id = '00000000-0000-0000-0000-0000000000a2'),
  '00000000-0000-0000-0000-0000000000a1'::uuid,
  '会員の行は残り、アカウントを消すまでは、アカウントを指す(AUTH-034)'
);
select is_empty(
  $$select 1 from public.member_addresses where member_id = '00000000-0000-0000-0000-0000000000a2'$$,
  '保存した送り先が消える(NFR-008)'
);
select is(
  (select count(*)::integer from public.member_addresses where member_id = '00000000-0000-0000-0000-0000000000b2'),
  1,
  'ほかの会員の送り先は消えない'
);
select is(
  (select count(*)::integer from public.expiring_links
   where auth_user_id = '00000000-0000-0000-0000-0000000000a1'
     and id in ('30000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-0000000000a2')
     and revoked_at is not null),
  2,
  'パスワードの再設定のリンクと、2段階認証の手段の登録のリンクが使えなくなる(AUTH-034)'
);
select is(
  (select revoked_at from public.expiring_links where id = '30000000-0000-0000-0000-0000000000a3'),
  null,
  '使ったリンクは、そのまま'
);
select is(
  (select reset_marker_hash from public.login_throttles where email_key = '\xa1'),
  null,
  '再設定のあとの印が消える(AUTH-034)'
);
select is_empty(
  $$select 1 from auth.sessions where user_id = '00000000-0000-0000-0000-0000000000a1'
    union all
    select 1 from public.login_sessions where auth_user_id = '00000000-0000-0000-0000-0000000000a1'$$,
  'ほかの画面を含め、ログインの状態が、Supabase の認証の記録とサイトの記録の両方から消える(AUTH-031)'
);
select ok(
  exists (select 1 from public.login_sessions where auth_user_id = '00000000-0000-0000-0000-0000000000b1')
  and (select revoked_at from public.expiring_links where id = '30000000-0000-0000-0000-0000000000b1') is null
  and (select reset_marker_hash from public.login_throttles where email_key = '\xb1') is not null,
  'ほかの会員のログインの状態、リンク、印は変わらない'
);

-- 退会した会員。
select ok(
  not public.account_withdrawal_allowed('00000000-0000-0000-0000-0000000000a2'),
  '退会した会員は、もう一度退会できない'
);
select is(
  public.account_withdraw_member(
    '10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', '\xa1'
  ),
  'rejected',
  '退会した会員の、消えたログインの状態では、rejected'
);

-- アカウントを消せていない会員を選ぶ(AUTH-038)。
select results_eq(
  $$select * from public.account_list_withdrawn_accounts(10)$$,
  $$values ('00000000-0000-0000-0000-0000000000a1'::uuid)$$,
  '退会して、アカウントがまだ残っている会員のアカウントだけを選ぶ'
);
delete from auth.users where id = '00000000-0000-0000-0000-0000000000a1';
select is(
  (select auth_user_id from public.members where id = '00000000-0000-0000-0000-0000000000a2'),
  null,
  'アカウントを消すと、会員の行は残り、アカウントを指さなくなる(AUTH-034)'
);
select is_empty(
  $$select * from public.account_list_withdrawn_accounts(10)$$,
  'アカウントを消した会員は、選ばれない'
);

select * from finish();
rollback;
