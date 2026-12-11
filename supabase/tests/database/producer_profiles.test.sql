-- 生産者の公開の情報(Issue #326)を確かめる。
-- だれでも、役割が外れていない生産者の行だけを読めること(「読み書きできる範囲」の「生産者と商品」、FR-163)、管理者は役割が外れた
-- 生産者の行も読めること(FR-196)、表へ直接は書けず、生産者は書き込みの関数で自分の行だけを書けること(AUTH-039、AUTH-040)、
-- 表記の必要な項目が欠けていると保存しないこと(FR-012)、掛売り契約の有無を保存でき(FR-286)、答えたあとは空に戻せないこと(ENT-005)を確かめる。
-- ログインしている人の求めは、立場を authenticated にし、アクセストークンの中身(request.jwt.claims)を置いて確かめる。
begin;
select plan(78);

-- 表、スキーマ、関数の権限(AUTH-039〜AUTH-041、TST-036)。
select ok(
  has_table_privilege('anon', 'public.producer_profiles', 'select')
  and has_table_privilege('authenticated', 'public.producer_profiles', 'select')
  and not has_table_privilege('anon', 'public.producer_profiles', 'insert, update, delete')
  and not has_table_privilege('authenticated', 'public.producer_profiles', 'insert, update, delete')
  and not has_table_privilege('service_role', 'public.producer_profiles', 'select, insert, update, delete'),
  '公開の情報の表は、anon と authenticated が読めるだけで、どの立場も直接は書けない'
);
select ok(
  has_schema_privilege('anon', 'private', 'usage')
  and has_schema_privilege('authenticated', 'private', 'usage')
  and not has_schema_privilege('anon', 'private', 'create')
  and not has_schema_privilege('authenticated', 'private', 'create'),
  'private のスキーマは、行ごとの決まりの中で関数を呼ぶために使えるだけで、作れない'
);
select ok(
  has_function_privilege('anon', 'private.producer_is_active(uuid)', 'execute')
  and has_function_privilege('authenticated', 'private.producer_is_active(uuid)', 'execute')
  and not has_function_privilege('service_role', 'private.producer_is_active(uuid)', 'execute'),
  '役割が外れていないかを確かめる関数は、行ごとの決まりで使う anon と authenticated だけが呼べる'
);
select ok(
  has_function_privilege('authenticated', 'private.producer_current_producer_id()', 'execute')
  and not has_function_privilege('anon', 'private.producer_current_producer_id()', 'execute')
  and not has_function_privilege('service_role', 'private.producer_current_producer_id()', 'execute'),
  '今の生産者の id を返す関数は、authenticated だけが呼べる'
);
select hasnt_function(
  'public', 'producer_current_producer_id', array[]::text[],
  '今の生産者の id を返す関数は、データの口に出す public のスキーマにない'
);
select ok(
  has_function_privilege('authenticated', 'private.account_current_admin_id()', 'execute')
  and not has_function_privilege('anon', 'private.account_current_admin_id()', 'execute')
  and not has_function_privilege('service_role', 'private.account_current_admin_id()', 'execute'),
  '今の管理者の id を返す関数は、authenticated だけが呼べる'
);
select hasnt_function(
  'public', 'account_current_admin_id', array[]::text[],
  '今の管理者の id を返す関数は、データの口に出す public のスキーマにない'
);
select ok(
  bool_and(
    has_function_privilege('authenticated', f, 'execute')
    and not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('service_role', f, 'execute')
  ),
  '公開の情報の書き込みの関数は、authenticated だけが呼べる'
)
from unnest(array[
  'public.producer_save_legal_notice(text, text, text, smallint, text, text, text, text)',
  'public.producer_save_page(text, text)',
  'public.producer_save_shipping_origin(smallint)',
  'public.producer_save_yamato_credit_contract(boolean)'
]::regprocedure[]) f;
select policies_are(
  'public', 'producer_profiles', array['producer_profiles_select_active', 'producer_profiles_select_admin'],
  '公開の情報の表の行ごとの決まりは、だれでも読むものと、管理者が読むものだけである'
);
select policies_are(
  'public', 'producers', array['producers_select_own'],
  '生産者の表の行ごとの決まりは、自分の行を読むものだけのまま広げない'
);

-- 用意: 会員 M(d1)、生産者 P1(11。2段階目を終えた 11、ログインの途中 12)、生産者 P2(21)、
-- 役割が外れた生産者 PR(31。会員は退会していない)、オーナー O(a1)。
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
  ('00000000-0000-0000-0000-000000000031', 'removed@example.com');
insert into public.admins (id, auth_user_id, role, removed_at) values
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'owner', null);
insert into public.members (id, auth_user_id, terms_agreed_at, withdrawn_at) values
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d1', now(), null),
  ('00000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000011', now(), null),
  ('00000000-0000-0000-0000-000000000022', '00000000-0000-0000-0000-000000000021', now(), null),
  ('00000000-0000-0000-0000-000000000032', '00000000-0000-0000-0000-000000000031', now(), null);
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
   '20000000-0000-0000-0000-000000000003', now(), null);
insert into auth.sessions (id, user_id, aal) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'aal2'),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', 'aal1'),
  ('10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011', 'aal2'),
  ('10000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000011', 'aal1'),
  ('10000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000021', 'aal2'),
  ('10000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000031', 'aal2');
insert into public.login_sessions (session_id, auth_user_id, second_factor_verified_at, created_at) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', now(), now()),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', null, now()),
  ('10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011', now(), now()),
  ('10000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000011', null, now()),
  ('10000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000021', now(), now()),
  ('10000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000031', now(), now());

-- 生産者の役割が付くと、公開の情報の行が、項目が空のまま作られる(トリガー)。
select results_eq(
  $$select producer_id from public.producer_profiles order by producer_id$$,
  $$values ('30000000-0000-0000-0000-000000000001'::uuid), ('30000000-0000-0000-0000-000000000002'::uuid),
           ('30000000-0000-0000-0000-000000000003'::uuid)$$,
  '生産者の役割が付くと、公開の情報の行が作られる'
);
select is(
  (select count(*)::integer from public.producer_profiles
   where display_name is null and introduction is null and seller_type is null and seller_name is null
     and representative_name is null and postal_code is null and prefecture_code is null and address_line is null
     and building is null and phone is null
     and shipping_prefecture_code is null),
  3,
  '作られた行の項目は、すべて空である'
);

-- PR は、表記を入れたあとで役割が外れた生産者とする(行は、その時点のまま残す。TRN-041、FR-166)。
update public.producer_profiles
set seller_type = 'individual', seller_name = '外れた生産者', postal_code = '0600001', prefecture_code = 1,
    address_line = '札幌市中央区1-1', phone = '0111111111'
where producer_id = '30000000-0000-0000-0000-000000000003';
update public.producers set removed_at = now() where id = '30000000-0000-0000-0000-000000000003';
select is(
  (select seller_name from public.producer_profiles where producer_id = '30000000-0000-0000-0000-000000000003'),
  '外れた生産者',
  '役割が外れても、公開の情報の行は、その時点のまま残る'
);
select throws_ok(
  $$update public.producer_profiles set seller_type = 'individual'
    where producer_id = '30000000-0000-0000-0000-000000000001'$$,
  '23514',
  null,
  '表記は、必要な項目が欠けた形では保存できない(表の決まり)'
);
select throws_ok(
  $$update public.producer_profiles
    set seller_type = 'corporation', seller_name = 'A', postal_code = '1000001', prefecture_code = 13,
        address_line = 'B', phone = '0111111111'
    where producer_id = '30000000-0000-0000-0000-000000000001'$$,
  '23514',
  null,
  '法人の表記は、代表者または責任者の氏名がないと保存できない(表の決まり)'
);

-- ログインしていない人。
set local role anon;
select results_eq(
  $$select producer_id from public.producer_profiles order by producer_id$$,
  $$values ('30000000-0000-0000-0000-000000000001'::uuid), ('30000000-0000-0000-0000-000000000002'::uuid)$$,
  'ログインしていない人は、役割が外れていない生産者の行だけを読める(FR-163)'
);
select throws_ok(
  $$update public.producer_profiles set display_name = 'x'$$,
  '42501',
  null,
  'ログインしていない人は、公開の情報の表を書き換えられない'
);
select throws_ok(
  $$select * from public.producers$$,
  '42501',
  null,
  'ログインしていない人は、生産者の表を読めない(読む範囲は、公開の情報の表だけである)'
);
select throws_ok(
  $$select public.producer_save_page('x', null)$$,
  '42501',
  null,
  'ログインしていない人は、書き込みの関数を呼べない'
);
select throws_ok(
  $$select public.producer_save_yamato_credit_contract(true)$$,
  '42501',
  null,
  'ログインしていない人は、掛売り契約の有無を保存できない'
);
select throws_ok(
  $$update public.producer_profiles set yamato_credit_contract = false$$,
  '42501',
  null,
  'ログインしていない人は、掛売り契約の有無を表へ直接は書き換えられない'
);

set local role authenticated;

-- 生産者でない会員 M。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000d1", "session_id": "10000000-0000-0000-0000-0000000000d1", "role": "authenticated", "aal": "aal1"}';
select results_eq(
  $$select producer_id from public.producer_profiles order by producer_id$$,
  $$values ('30000000-0000-0000-0000-000000000001'::uuid), ('30000000-0000-0000-0000-000000000002'::uuid)$$,
  '会員は、役割が外れていない生産者の行だけを読める'
);
select is(
  public.producer_save_legal_notice('individual', 'M', '1000001', 13::smallint, '千代田区1-1', '0311111111'),
  'not_producer',
  '生産者でない会員は、表記を保存できない'
);
select is(public.producer_save_page('M', null), 'not_producer', '生産者でない会員は、生産者のページの情報を保存できない');
select is(public.producer_save_shipping_origin(13::smallint), 'not_producer', '生産者でない会員は、発送元を保存できない');
select is(public.producer_save_yamato_credit_contract(false), 'not_producer', '生産者でない会員は、掛売り契約の有無を保存できない');

-- オーナー O。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000a1", "role": "authenticated", "aal": "aal2"}';
select results_eq(
  $$select producer_id from public.producer_profiles order by producer_id$$,
  $$values ('30000000-0000-0000-0000-000000000001'::uuid), ('30000000-0000-0000-0000-000000000002'::uuid),
           ('30000000-0000-0000-0000-000000000003'::uuid)$$,
  '管理者は、役割が外れた生産者の行も読める(FR-196)'
);
select is(
  public.producer_save_page('O', null),
  'not_producer',
  '管理者は、生産者の公開の情報を書き換えられない'
);
select is(
  public.producer_save_yamato_credit_contract(false),
  'not_producer',
  '管理者は、生産者の掛売り契約の有無を書き換えられない'
);

-- 役割が外れた生産者 PR。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000000031", "session_id": "10000000-0000-0000-0000-000000000031", "role": "authenticated", "aal": "aal2"}';
select results_eq(
  $$select producer_id from public.producer_profiles order by producer_id$$,
  $$values ('30000000-0000-0000-0000-000000000001'::uuid), ('30000000-0000-0000-0000-000000000002'::uuid)$$,
  '役割が外れた生産者は、自分の行も読めない(TRN-045)'
);
select is(
  public.producer_save_legal_notice('individual', '書き換え', '1000001', 13::smallint, '千代田区1-1', '0311111111'),
  'not_producer',
  '役割が外れた生産者は、表記を書き換えられない'
);
select is(
  public.producer_save_yamato_credit_contract(false),
  'not_producer',
  '役割が外れた生産者は、掛売り契約の有無を書き換えられない'
);

-- 生産者 P1 の、ログインの途中(2段階目を終えていない)。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000000011", "session_id": "10000000-0000-0000-0000-000000000012", "role": "authenticated", "aal": "aal1"}';
select is(
  public.producer_save_page('途中', null),
  'not_producer',
  'ログインの途中の生産者は、公開の情報を書き換えられない(AUTH-013)'
);
select is(
  public.producer_save_yamato_credit_contract(false),
  'not_producer',
  'ログインの途中の生産者は、掛売り契約の有無を書き換えられない(AUTH-013)'
);

-- 生産者 P1 の、2段階目を終えたログインの状態。
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000000011", "session_id": "10000000-0000-0000-0000-000000000011", "role": "authenticated", "aal": "aal2"}';
select results_eq(
  $$select producer_id from public.producer_profiles order by producer_id$$,
  $$values ('30000000-0000-0000-0000-000000000001'::uuid), ('30000000-0000-0000-0000-000000000002'::uuid)$$,
  '生産者は、役割が外れていない生産者の行を読める'
);
select throws_ok(
  $$update public.producer_profiles set display_name = 'x' where producer_id = '30000000-0000-0000-0000-000000000001'$$,
  '42501',
  null,
  '生産者は、自分の行も、表へ直接は書き換えられない'
);
select throws_ok(
  $$insert into public.producer_profiles (producer_id) values ('30000000-0000-0000-0000-000000000003')$$,
  '42501',
  null,
  '生産者は、公開の情報の行を作れない'
);
select throws_ok(
  $$delete from public.producer_profiles$$,
  '42501',
  null,
  '生産者は、公開の情報の行を消せない'
);

-- 表記(FR-012)。
select is(
  public.producer_save_legal_notice('individual', '山田 太郎', '1000001', 13::smallint, '千代田区千代田1-1', '0311112222', '渡しても入らない', 'テストビル 2階'),
  'saved',
  '個人の表記を保存できる'
);
select row_eq(
  $$select seller_type, seller_name, representative_name, postal_code, prefecture_code, address_line, building, phone
    from public.producer_profiles where producer_id = '30000000-0000-0000-0000-000000000001'$$,
  row('individual'::text, '山田 太郎'::text, null::text, '1000001'::text, 13::smallint, '千代田区千代田1-1'::text,
      'テストビル 2階'::text, '0311112222'::text),
  '個人の表記では、代表者または責任者の氏名を空にして保存する。住所は、分けて保存する'
);
select is(
  public.producer_save_legal_notice('corporation', '株式会社 天空', '1000001', 13::smallint, '千代田区千代田1-1', '0311112222', '山田 花子'),
  'saved',
  '法人の表記を、代表者または責任者の氏名とともに保存できる'
);
select row_eq(
  $$select representative_name, building from public.producer_profiles
    where producer_id = '30000000-0000-0000-0000-000000000001'$$,
  row('山田 花子'::text, null::text),
  '法人の表記では、代表者または責任者の氏名を保存する。建物名は、渡さないと空にする'
);
select is(
  public.producer_save_legal_notice('corporation', '株式会社 天空', '1000001', 13::smallint, '千代田区千代田1-1', '0311112222'),
  'invalid',
  '法人で、代表者または責任者の氏名がないときは、保存しない'
);
select is(
  public.producer_save_legal_notice('individual', null, '1000001', 13::smallint, '千代田区千代田1-1', '0311112222'),
  'invalid',
  '氏名(名称)がないときは、保存しない'
);
select is(
  public.producer_save_legal_notice('individual', '山田', null, 13::smallint, '千代田区千代田1-1', '0311112222'),
  'invalid',
  '郵便番号がないときは、保存しない'
);
select is(
  public.producer_save_legal_notice('individual', '山田', '1000001', null, '千代田区千代田1-1', '0311112222'),
  'invalid',
  '都道府県がないときは、保存しない'
);
select is(
  public.producer_save_legal_notice('individual', '山田', '1000001', 13::smallint, null, '0311112222'),
  'invalid',
  '市区町村と番地がないときは、保存しない'
);
select is(
  public.producer_save_legal_notice('individual', '山田', '1000001', 13::smallint, '千代田区千代田1-1', null),
  'invalid',
  '電話番号がないときは、保存しない'
);
select is(
  public.producer_save_legal_notice(null, '山田', '1000001', 13::smallint, '千代田区千代田1-1', '0311112222'),
  'invalid',
  '個人か法人かがないときは、保存しない'
);
select is(
  public.producer_save_legal_notice(null, null, null, null, null, null),
  'invalid',
  'すべて空で呼んでも、保存しない(登録した表記を消さない)'
);
select is(
  public.producer_save_legal_notice('other', '山田', '1000001', 13::smallint, '千代田区千代田1-1', '0311112222'),
  'invalid',
  '個人か法人かのほかの値は、保存しない'
);
select is(
  public.producer_save_legal_notice('individual', '', '1000001', 13::smallint, '千代田区千代田1-1', '0311112222'),
  'invalid',
  '空の氏名(名称)は、保存しない'
);
select is(
  public.producer_save_legal_notice('individual', '山田', '100-0001', 13::smallint, '千代田区千代田1-1', '0311112222'),
  'invalid',
  '形の違う郵便番号は、保存しない'
);
select is(
  public.producer_save_legal_notice('individual', '山田', '1000001', 48::smallint, '千代田区千代田1-1', '0311112222'),
  'invalid',
  '都道府県の番号でない値の表記は、保存しない'
);
select is(
  public.producer_save_legal_notice('individual', '山田', '1000001', 13::smallint, repeat('あ', 101), '0311112222'),
  'invalid',
  '長すぎる市区町村と番地は、保存しない'
);
select is(
  public.producer_save_legal_notice('individual', '山田', '1000001', 13::smallint, '千代田区千代田1-1', '0311112222', null, ''),
  'invalid',
  '空の文字の建物名は、保存しない'
);
select is(
  public.producer_save_legal_notice('individual', '山田', '1000001', 13::smallint, '千代田区千代田1-1', '03-1111-2222'),
  'invalid',
  '形の違う電話番号は、保存しない'
);
select row_eq(
  $$select seller_type, seller_name, representative_name, postal_code
    from public.producer_profiles where producer_id = '30000000-0000-0000-0000-000000000001'$$,
  row('corporation'::text, '株式会社 天空'::text, '山田 花子'::text, '1000001'::text),
  '保存しなかったときは、前の表記のまま変えない'
);

-- 生産者のページの情報(FR-014)。
select is(public.producer_save_page('天空の森', 'エミューを育てています。'), 'saved', '生産者のページの情報を保存できる');
select row_eq(
  $$select display_name, introduction from public.producer_profiles where producer_id = '30000000-0000-0000-0000-000000000001'$$,
  row('天空の森'::text, 'エミューを育てています。'::text),
  '生産者のページの情報が保存される'
);
select is(public.producer_save_page(repeat('あ', 51), null), 'invalid', '長すぎる表示名は、保存しない');
select is(public.producer_save_page(' 天空', null), 'invalid', '前後に空白のある表示名は、保存しない');
select is(public.producer_save_page(), 'saved', '生産者のページの情報は、空にできる');
select row_eq(
  $$select display_name, introduction from public.producer_profiles where producer_id = '30000000-0000-0000-0000-000000000001'$$,
  row(null::text, null::text),
  '生産者のページの情報が空になる'
);

-- 発送元の都道府県(FR-028)。
select is(public.producer_save_shipping_origin(13::smallint), 'saved', '発送元の都道府県を保存できる');
select is(
  (select shipping_prefecture_code from public.producer_profiles where producer_id = '30000000-0000-0000-0000-000000000001'),
  13::smallint,
  '発送元の都道府県が保存される'
);
select is(public.producer_save_shipping_origin(0::smallint), 'invalid', '都道府県の番号でない値は、保存しない(0)');
select is(public.producer_save_shipping_origin(48::smallint), 'invalid', '都道府県の番号でない値は、保存しない(48)');
select is(public.producer_save_shipping_origin(null), 'invalid', '発送元の都道府県は、空にできない');

-- 掛売り契約の有無(FR-286)。
select throws_ok(
  $$update public.producer_profiles set yamato_credit_contract = false where producer_id = '30000000-0000-0000-0000-000000000001'$$,
  '42501',
  null,
  '生産者は、自分の掛売り契約の有無も、表へ直接は書き換えられない'
);
select is(public.producer_save_yamato_credit_contract(false), 'saved', '掛売り契約を結んでいないことを保存できる');
select is(
  (select yamato_credit_contract from public.producer_profiles where producer_id = '30000000-0000-0000-0000-000000000001'),
  false,
  '結んでいないことが保存される'
);
select is(public.producer_save_yamato_credit_contract(true), 'saved', '掛売り契約を結んでいることに変えられる');
select is(
  (select yamato_credit_contract from public.producer_profiles where producer_id = '30000000-0000-0000-0000-000000000001'),
  true,
  '結んでいることに変わる'
);
select is(public.producer_save_yamato_credit_contract(null), 'invalid', '答えたあとは、答えていない状態(空)に戻せない');
select is(
  (select yamato_credit_contract from public.producer_profiles where producer_id = '30000000-0000-0000-0000-000000000001'),
  true,
  '保存しなかったときは、前の答えのまま変えない'
);

-- ほかの生産者の行は変わらない(TST-036)。
reset role;
select row_eq(
  $$select display_name, seller_name, shipping_prefecture_code, yamato_credit_contract from public.producer_profiles
    where producer_id = '30000000-0000-0000-0000-000000000002'$$,
  row(null::text, null::text, null::smallint, null::boolean),
  '生産者の書き込みは、ほかの生産者の行を変えない'
);
select row_eq(
  $$select seller_name, address_line, yamato_credit_contract from public.producer_profiles
    where producer_id = '30000000-0000-0000-0000-000000000003'$$,
  row('外れた生産者'::text, '札幌市中央区1-1'::text, null::boolean),
  '役割が外れた生産者の行は、書き込みの関数の求めでも変わらない'
);

select * from finish();
rollback;
