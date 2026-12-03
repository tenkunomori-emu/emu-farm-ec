-- 送り先の住所(Issue #262)の表と関数を確かめる。
-- ログインしている会員の求めは、立場を authenticated にし、アクセストークンの中身(request.jwt.claims)を置いて確かめる。
begin;
select plan(33);

-- 表と関数の権限(AUTH-039〜AUTH-041、TST-036)。
select ok(
  (select relrowsecurity from pg_class where oid = 'public.member_addresses'::regclass),
  '送り先の住所の表は、RLS が有効'
);
select ok(
  has_table_privilege('authenticated', 'public.member_addresses', 'select, insert, update, delete')
  and not has_table_privilege('anon', 'public.member_addresses', 'select, insert, update, delete')
  and not has_table_privilege('service_role', 'public.member_addresses', 'select, insert, update, delete'),
  '送り先の住所の表は、authenticated だけが届き、anon と service_role からは届かない'
);
select ok(
  bool_and(
    has_function_privilege('authenticated', f, 'execute')
    and not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('service_role', f, 'execute')
  ),
  '送り先の住所の関数は、authenticated だけが呼べる'
)
from unnest(array[
  'public.member_add_address(text, text, smallint, text, text, boolean, text)',
  'public.member_update_address(uuid, text, text, smallint, text, text, boolean, text)',
  'public.member_set_default_address(uuid)',
  'public.member_delete_address(uuid)'
]::regprocedure[]) f;
select ok(
  not has_function_privilege('anon', 'public.member_addresses_check_limit()', 'execute')
  and not has_function_privilege('authenticated', 'public.member_addresses_check_limit()', 'execute')
  and not has_function_privilege('service_role', 'public.member_addresses_check_limit()', 'execute'),
  '上限を確かめるトリガーの関数は、データの口から呼べない'
);

-- 用意: 会員 A、会員 B(どちらもログインを終えている)。
delete from public.login_sessions;
delete from public.sent_notifications;
delete from public.expiring_links;
delete from public.member_addresses;
delete from public.members;
delete from auth.users;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.com'),
  ('00000000-0000-0000-0000-0000000000b1', 'b@example.com');

insert into public.members (id, auth_user_id, terms_agreed_at) values
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', now()),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', now());

insert into auth.sessions (id, user_id) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1'),
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1');

select public.account_record_login('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1');
select public.account_record_login('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1');

-- 会員 B の住所(会員 A から見えないことを確かめるため)。
insert into public.member_addresses (
  id, member_id, recipient_name, postal_code, prefecture_code, address_line, phone, is_default
) values (
  '20000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b2',
  '会員B', '1000001', 13, '千代田区千代田1-1', '0312345678', true
);

-- 会員 A としての求め。
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';

-- 保存(FR-153)といつもの送り先(FR-154)。
select is(
  (public.member_add_address('自宅', '0600001', 1::smallint, '札幌市中央区北1条西1', '0111234567', true, null)).status,
  'saved',
  '住所を保存できる'
);
select is(
  (public.member_add_address('実家', '9000001', 47::smallint, '那覇市1-1', '09012345678', false, 'ハイツ101')).status,
  'saved',
  '2つ目の住所を保存できる(FR-153)'
);
select results_eq(
  $$select recipient_name, is_default from public.member_addresses order by created_at, recipient_name$$,
  $$values ('実家'::text, false), ('自宅'::text, true)$$,
  '自分の住所だけが読め、いつもの送り先は選んだ1つだけ'
);
select is(
  (public.member_add_address('祖母', '1000001', 13::smallint, '千代田区1-1', '0312345678', true, null)).status,
  'saved',
  'いつもの送り先にして保存できる'
);
select results_eq(
  $$select recipient_name from public.member_addresses where is_default$$,
  $$values ('祖母'::text)$$,
  'いつもの送り先にすると、前のいつもの送り先は外れる(FR-154)'
);
select is(
  (public.member_set_default_address((select id from public.member_addresses where recipient_name = '実家'))).status,
  'saved',
  'いつもの送り先を替えられる'
);
select results_eq(
  $$select recipient_name from public.member_addresses where is_default$$,
  $$values ('実家'::text)$$,
  'いつもの送り先を替えると、前のいつもの送り先は外れる'
);

-- 更新。チェックを外すと、いつもの送り先なしになる。
select is(
  (public.member_update_address(
    (select id from public.member_addresses where recipient_name = '実家'),
    '実家(母)', '9000002', 47::smallint, '那覇市2-2', '09087654321', false, null
  )).status,
  'saved',
  '住所を更新できる(FR-153)'
);
select results_eq(
  $$select recipient_name, postal_code, building, phone, is_default from public.member_addresses where postal_code = '9000002'$$,
  $$values ('実家(母)'::text, '9000002'::text, null::text, '09087654321'::text, false)$$,
  '更新した値が残り、チェックを外すといつもの送り先でなくなる'
);
select is_empty(
  $$select 1 from public.member_addresses where is_default$$,
  'いつもの送り先なしになる'
);

-- 削除。いつもの送り先を消すと、いつもの送り先なしになり、ほかの住所を自動で選ばない。
select public.member_set_default_address((select id from public.member_addresses where recipient_name = '祖母'));
select is(
  (public.member_delete_address((select id from public.member_addresses where recipient_name = '祖母'))).status,
  'saved',
  '住所を消せる(FR-153)'
);
select is_empty(
  $$select 1 from public.member_addresses where is_default$$,
  'いつもの送り先を消すと、いつもの送り先なしになる'
);

-- ほかの会員の住所と、見つからない住所。
select is(
  (public.member_update_address(
    '20000000-0000-0000-0000-0000000000b1', '書き換え', '1000001', 13::smallint, 'x', '0312345678', false, null
  )).status,
  'not_found',
  'ほかの会員の住所は、更新できない'
);
select is(
  (public.member_delete_address('20000000-0000-0000-0000-0000000000b1')).status,
  'not_found',
  'ほかの会員の住所は、消せない'
);
select is(
  (public.member_set_default_address('20000000-0000-0000-0000-0000000000b1')).status,
  'not_found',
  'ほかの会員の住所は、いつもの送り先にできない'
);
select is(
  (public.member_delete_address('20000000-0000-0000-0000-0000000000ff')).status,
  'not_found',
  'ない住所(ほかの画面で消された住所)は、not_found'
);
select throws_ok(
  $$insert into public.member_addresses (member_id, recipient_name, postal_code, prefecture_code, address_line, phone)
    values ('00000000-0000-0000-0000-0000000000b2', '他人', '1000001', 13, 'x', '0312345678')$$,
  '42501',
  null,
  '表に直接書いても、ほかの会員の住所は作れない'
);
select is_empty(
  $$update public.member_addresses set recipient_name = 'x' where id = '20000000-0000-0000-0000-0000000000b1' returning 1$$,
  '表に直接書いても、ほかの会員の住所は変えられない'
);

-- 項目の形の決まり(SYS-017)。
select throws_ok(
  $$select public.member_add_address('名前', '123-4567', 13::smallint, 'x', '0312345678', false, null)$$,
  '23514', null, '郵便番号は、数字7桁だけ'
);
select throws_ok(
  $$select public.member_add_address('名前', '1234567', 48::smallint, 'x', '0312345678', false, null)$$,
  '23514', null, '都道府県の番号は、1〜47 だけ'
);
select throws_ok(
  $$select public.member_add_address('名前', '1234567', 13::smallint, 'x', '03-1234-5678', false, null)$$,
  '23514', null, '電話番号は、0で始まる数字10桁か11桁だけ'
);
select throws_ok(
  $$select public.member_add_address(' 名前', '1234567', 13::smallint, 'x', '0312345678', false, null)$$,
  '23514', null, '氏名の前後に空白は入らない'
);
select throws_ok(
  $$select public.member_add_address('名前', '1234567', 13::smallint, 'x', '0312345678', false, '')$$,
  '23514', null, '建物名などは、空の文字ではなく、null で持つ'
);
select throws_ok(
  $$select public.member_add_address(repeat('あ', 51), '1234567', 13::smallint, 'x', '0312345678', false, null)$$,
  '23514', null, '氏名は50文字まで'
);

-- 保存できるのは、1人20件まで(議事録_2026_1203)。今は2件ある。
select public.member_add_address('追加' || n, '1234567', 13::smallint, 'x', '0312345678', false, null)
from generate_series(1, 18) n;
select is(
  (select count(*)::integer from public.member_addresses),
  20,
  '20件まで保存できる'
);
select is(
  (public.member_add_address('21件目', '1234567', 13::smallint, 'x', '0312345678', false, null)).status,
  'limit_reached',
  '21件目は、保存せず limit_reached を返す'
);
select throws_ok(
  $$insert into public.member_addresses (member_id, recipient_name, postal_code, prefecture_code, address_line, phone)
    values ('00000000-0000-0000-0000-0000000000a2', '21件目', '1000001', 13, 'x', '0312345678')$$,
  'P0001',
  'member_addresses_limit',
  '表に直接書いても、21件目は作れない'
);

-- ログインを終えた会員でない求め(記録にないログインの状態)。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000ff", "role": "authenticated"}';
select is(
  (public.member_add_address('名前', '1234567', 13::smallint, 'x', '0312345678', false, null)).status,
  'not_signed_in',
  '記録にないログインの状態では、保存しない'
);
select is_empty(
  $$select 1 from public.member_addresses$$,
  '記録にないログインの状態では、住所を読めない'
);

select * from finish();
rollback;
