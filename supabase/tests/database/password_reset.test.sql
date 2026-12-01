-- パスワードの再設定と、ログインの制限(Issue #233)の表と関数を確かめる。
-- 期限は、記録した日時を過去にして確かめる(TST-025)。
begin;
select plan(44);

-- 表と関数の権限(AUTH-039〜AUTH-041、TST-036)。
select ok(
  (select relrowsecurity from pg_class where oid = 'public.login_throttles'::regclass),
  'ログインの制限の記録の表は、RLS が有効'
);
select ok(
  not has_table_privilege('anon', 'public.login_throttles', 'select, insert, update, delete')
  and not has_table_privilege('authenticated', 'public.login_throttles', 'select, insert, update, delete'),
  'ログインの制限の記録の表は、anon と authenticated から届かない'
);
select ok(
  bool_and(
    has_function_privilege('service_role', f, 'execute')
    and not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('authenticated', f, 'execute')
  ),
  '再設定とログインの制限の関数は、service_role だけが呼べる'
)
from unnest(array[
  'public.account_login_allowed(bytea, bytea)',
  'public.account_record_login_failure(bytea)',
  'public.account_record_login_success(bytea, uuid)',
  'public.account_record_password_reset(uuid, uuid, bytea, timestamptz, uuid)',
  'public.account_check_password_reset_link(bytea)',
  'public.account_claim_password_reset(bytea)',
  'public.account_finish_password_reset(uuid, bytea, bytea)',
  'public.account_delete_idle_login_throttles(integer)'
]) as f;

-- 用意: 会員 A、会員 B、確認を待っている申し込み P、退会の書き込みのあとアカウントを消す前の会員 W。
delete from public.login_throttles;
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

-- 再設定の申し込み(FR-149)。会員のときだけ、リンクと知らせを記録する。
select is(
  public.account_record_password_reset(
    '00000000-0000-0000-0000-0000000000a1', '20000000-0000-0000-0000-0000000000a1',
    '\xa1', now() + interval '1 hour', '30000000-0000-0000-0000-0000000000a1'),
  true,
  '会員のアカウントは、再設定のリンクを記録する'
);
select is(
  (select kind from public.sent_notifications where recipient_link_id = '20000000-0000-0000-0000-0000000000a1'),
  'password_reset',
  '再設定の知らせを、リンクと同じ書き込みで記録する'
);
select is(
  public.account_record_password_reset(
    '00000000-0000-0000-0000-0000000000c1', '20000000-0000-0000-0000-0000000000c1',
    '\xc1', now() + interval '1 hour', '30000000-0000-0000-0000-0000000000c1'),
  false,
  '確認を待っている申し込みは、記録しない'
);
select is(
  public.account_record_password_reset(
    '00000000-0000-0000-0000-0000000000d1', '20000000-0000-0000-0000-0000000000d1',
    '\xd1', now() + interval '1 hour', '30000000-0000-0000-0000-0000000000d1'),
  false,
  '退会した会員は、記録しない'
);
select is(
  (select count(*)::integer from public.expiring_links where purpose = 'password_reset'),
  1,
  '記録したリンクは、会員 A の1つだけ'
);

-- 新しいリンクを出すと、前のリンクは使えない(AUTH-018)。
select is(
  public.account_record_password_reset(
    '00000000-0000-0000-0000-0000000000a1', '20000000-0000-0000-0000-0000000000a2',
    '\xa2', now() + interval '1 hour', '30000000-0000-0000-0000-0000000000a2'),
  true,
  'もう一度申し込むと、新しいリンクを記録する'
);
select is(
  public.account_check_password_reset_link('\xa1'),
  'used',
  '前のリンクは、使えなくなる'
);
select is(
  public.account_check_password_reset_link('\xa2'),
  'usable',
  '新しいリンクは、使える'
);

-- リンクを確かめても、使ったことにはしない(AUTH-017)。
select is(
  (select used_at from public.expiring_links where id = '20000000-0000-0000-0000-0000000000a2'),
  null,
  'リンクを確かめても、使った日時は入らない'
);
select is(
  public.account_check_password_reset_link('\xff'),
  'not_found',
  'ないリンクは、not_found'
);
insert into public.expiring_links (id, purpose, auth_user_id, token_hash, expires_at)
values ('20000000-0000-0000-0000-0000000000c2', 'registration_confirmation',
  '00000000-0000-0000-0000-0000000000c1', '\xc2', now() + interval '1 hour');
select is(
  (public.account_claim_password_reset('\xc2')).status,
  'not_found',
  '用途の違うリンクは、再設定のリンクとして扱わない'
);

-- 期限を過ぎたリンク(AUTH-016)。
do $$ begin perform public.account_record_password_reset(
  '00000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-0000000000b1',
  '\xb1', now() + interval '1 hour', '30000000-0000-0000-0000-0000000000b1'); end $$;
update public.expiring_links
set created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour'
where id = '20000000-0000-0000-0000-0000000000b1';
select is(
  public.account_check_password_reset_link('\xb1'),
  'expired',
  '期限を過ぎたリンクは、expired'
);
select is(
  (public.account_claim_password_reset('\xb1')).status,
  'expired',
  '期限を過ぎたリンクでは、再設定できない'
);

-- リンクを使う(FR-150、FR-246、AUTH-031)。その人のログインの状態を、すべて終わらせる。
insert into public.login_sessions (session_id, auth_user_id) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1'),
  ('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1'),
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1');
insert into auth.sessions (id, user_id) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1'),
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1');

select is(
  public.account_claim_password_reset('\xa2'),
  row('claimed', '00000000-0000-0000-0000-0000000000a1'::uuid, 'a@example.com', 'member')::public.account_password_reset_claim,
  '使えるリンクは、アカウントとメールアドレスと、アカウントの種類を返す'
);
select isnt(
  (select used_at from public.expiring_links where id = '20000000-0000-0000-0000-0000000000a2'),
  null,
  'リンクを使った日時が入る'
);
select is(
  (select array_agg(session_id) from public.login_sessions),
  array['10000000-0000-0000-0000-0000000000b1']::uuid[],
  'その人のログインの状態の記録は、すべて消え、ほかの人のものは残る'
);
select is(
  (select array_agg(id) from auth.sessions),
  array['10000000-0000-0000-0000-0000000000b1']::uuid[],
  'その人の Supabase の認証のログインの状態も、すべて消え、ほかの人のものは残る'
);
select is(
  (public.account_claim_password_reset('\xa2')).status,
  'used',
  '一度使ったリンクは、もう使えない'
);
select is(
  public.account_check_password_reset_link('\xa2'),
  'used',
  '一度使ったリンクを確かめると、used'
);

-- リンクを使ったあと、パスワードを変えるまでの間に、前のパスワードでログインされても、再設定を終えると終わらせる(FR-246)。
insert into public.login_sessions (session_id, auth_user_id) values
  ('10000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a1');
insert into auth.sessions (id, user_id) values
  ('10000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a1');
do $$ begin perform public.account_finish_password_reset('00000000-0000-0000-0000-0000000000a1', '\x04', '\xee'); end $$;
select is(
  (select count(*)::integer from public.login_sessions where auth_user_id = '00000000-0000-0000-0000-0000000000a1')
    + (select count(*)::integer from auth.sessions where user_id = '00000000-0000-0000-0000-0000000000a1'),
  0,
  '再設定を終えると、リンクを使ったあとにできたログインの状態も終わらせる'
);
select is(
  (select array_agg(session_id) from public.login_sessions),
  array['10000000-0000-0000-0000-0000000000b1']::uuid[],
  'ほかの人のログインの状態は、残る'
);
select is(
  public.account_record_login('10000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a1'),
  'rejected',
  '再設定を終えたあとに、前のパスワードでのログインを記録しようとしても、記録しない'
);
delete from public.login_throttles where email_key = '\x04';

-- リンクを出したあとに退会した会員は、再設定できない。
do $$ begin perform public.account_record_password_reset(
  '00000000-0000-0000-0000-0000000000a1', '20000000-0000-0000-0000-0000000000a3',
  '\xa3', now() + interval '1 hour', '30000000-0000-0000-0000-0000000000a3'); end $$;
update public.members set withdrawn_at = now() where id = '00000000-0000-0000-0000-0000000000a2';
select is(
  public.account_check_password_reset_link('\xa3'),
  'not_found',
  '退会した会員のリンクは、not_found'
);
select is(
  (public.account_claim_password_reset('\xa3')).status,
  'not_found',
  '退会した会員のリンクでは、再設定できない'
);
update public.members set withdrawn_at = null where id = '00000000-0000-0000-0000-0000000000a2';

-- ログインの制限(AUTH-026)。10回続けて間違えると、受け付けない。
do $$ begin perform public.account_record_login_failure('\x01') from generate_series(1, 9); end $$;
select is(
  public.account_login_allowed('\x01', null),
  true,
  '9回の間違いでは、まだ受け付ける'
);
do $$ begin perform public.account_record_login_failure('\x01'); end $$;
select is(
  (select password_failures from public.login_throttles where email_key = '\x01'),
  10,
  '間違いを10回数える'
);
select is(
  public.account_login_allowed('\x01', null),
  false,
  '10回続けて間違えると、受け付けない'
);
select is(
  public.account_login_allowed('\x02', null),
  true,
  'ほかのメールアドレスは、受け付ける'
);

-- 最後の間違いから30分たつと、受け付け、次の間違いは1回目から数える。
update public.login_throttles
set last_password_failure_at = now() - interval '30 minutes'
where email_key = '\x01';
select is(
  public.account_login_allowed('\x01', null),
  true,
  '最後の間違いから30分たつと、受け付ける'
);
do $$ begin perform public.account_record_login_failure('\x01'); end $$;
select is(
  (select password_failures from public.login_throttles where email_key = '\x01'),
  1,
  '30分たったあとの間違いは、1回目から数える'
);

-- ログインに成功すると、数を0に戻す。
do $$ begin perform public.account_record_login_failure('\x01') from generate_series(1, 9); end $$;
do $$ begin perform public.account_record_login_success('\x01', '00000000-0000-0000-0000-0000000000a1'); end $$;
select is(
  public.account_login_allowed('\x01', null),
  true,
  'ログインに成功すると、数を0に戻す'
);

-- 再設定のあとの印(AUTH-027)。
do $$ begin perform public.account_record_login_failure('\x03') from generate_series(1, 10); end $$;
do $$ begin perform public.account_finish_password_reset('00000000-0000-0000-0000-0000000000a1', '\x03', '\xee'); end $$;
select is(
  (select password_failures from public.login_throttles where email_key = '\x03'),
  0,
  '再設定を終えると、数を0に戻す'
);
do $$ begin perform public.account_record_login_failure('\x03') from generate_series(1, 10); end $$;
select is(
  public.account_login_allowed('\x03', '\xee'),
  true,
  '再設定のあとに10回間違えられても、印のあるブラウザは受け付ける'
);
select is(
  public.account_login_allowed('\x03', null),
  false,
  '印のないブラウザは、受け付けない'
);
select is(
  public.account_login_allowed('\x03', '\xef'),
  false,
  '違う印では、受け付けない'
);
update public.login_throttles
set reset_marker_issued_at = now() - interval '1 hour'
where email_key = '\x03';
select is(
  public.account_login_allowed('\x03', '\xee'),
  false,
  '出してから1時間たった印では、受け付けない'
);
update public.login_throttles
set reset_marker_issued_at = now()
where email_key = '\x03';
select is(
  public.account_record_login_success('\x03', '00000000-0000-0000-0000-0000000000a1'),
  true,
  '会員のログインでは、印を使えなくしたことを返す'
);
select is(
  (select reset_marker_hash from public.login_throttles where email_key = '\x03'),
  null,
  '会員は、ログインを終えると、印は使えなくなる'
);

-- 役目を終えた記録を消す(OPS-039)。
delete from public.login_throttles;
insert into public.login_throttles
  (email_key, password_failures, last_password_failure_at, reset_marker_hash, reset_marker_issued_at)
values
  ('\x10', 0, null, null, null),
  ('\x11', 3, now() - interval '30 minutes', null, null),
  ('\x12', 3, now() - interval '29 minutes', null, null),
  ('\x13', 0, null, '\xee', now() - interval '59 minutes'),
  ('\x14', 0, null, '\xee', now() - interval '1 hour');
select is(
  public.account_delete_idle_login_throttles(100),
  3,
  '数が0で使える印のない記録と、最後の間違いから30分たった記録を消す'
);
select is(
  (select array_agg(email_key order by email_key) from public.login_throttles),
  array['\x12', '\x13']::bytea[],
  '30分たっていない間違いと、使える印のある記録は残る'
);
select is(
  public.account_delete_idle_login_throttles(100),
  0,
  'もう一度呼んでも、残る記録は消さない'
);


select * from finish();
rollback;
