-- 届かなかったメールの記録(Issue #235)の表と関数を確かめる。
begin;
select plan(7);

-- 単体テスト(Vitest)などが残した記録に、結果が左右されないように、このテストの中だけで空にする(最後に rollback で戻る)。
delete from public.sent_notifications;
delete from public.expiring_links;
delete from public.members;
delete from auth.users;

-- テストの記録を作る。知らせ A: 送っていない。知らせ B: 送った。知らせ C: 送らないと決めた。
insert into auth.users (id, email, created_at) values
  ('00000000-0000-0000-0000-0000000000e1', 'e1@example.com', now()),
  ('00000000-0000-0000-0000-0000000000e2', 'e2@example.com', now()),
  ('00000000-0000-0000-0000-0000000000e3', 'e3@example.com', now());
insert into public.expiring_links (id, purpose, auth_user_id, token_hash, expires_at) values
  ('10000000-0000-0000-0000-0000000000e1', 'registration_confirmation',
   '00000000-0000-0000-0000-0000000000e1', '\xe1', now() + interval '1 hour'),
  ('10000000-0000-0000-0000-0000000000e2', 'registration_confirmation',
   '00000000-0000-0000-0000-0000000000e2', '\xe2', now() + interval '1 hour'),
  ('10000000-0000-0000-0000-0000000000e3', 'registration_confirmation',
   '00000000-0000-0000-0000-0000000000e3', '\xe3', now() + interval '1 hour');
insert into public.sent_notifications (id, kind, recipient_link_id, sent_at, skipped_at) values
  ('20000000-0000-0000-0000-0000000000e1', 'registration_confirmation',
   '10000000-0000-0000-0000-0000000000e1', null, null),
  ('20000000-0000-0000-0000-0000000000e2', 'registration_confirmation',
   '10000000-0000-0000-0000-0000000000e2', now(), null),
  ('20000000-0000-0000-0000-0000000000e3', 'registration_confirmation',
   '10000000-0000-0000-0000-0000000000e3', null, now());

select has_column('public', 'sent_notifications', 'undelivered_at', '送った知らせに、届かなかったことが分かった日時の列がある');

select ok(
  exists (
    select 1 from public.notification_list_unsent(100)
    where id = '20000000-0000-0000-0000-0000000000e1'
  ),
  '届かなかった日時のない、送っていない知らせは、送り直す知らせに入る'
);

-- 送るときに、宛先を受け付けなかった(IF-107)。
update public.sent_notifications set undelivered_at = now()
where id = '20000000-0000-0000-0000-0000000000e1';
select ok(
  not exists (
    select 1 from public.notification_list_unsent(100)
    where id = '20000000-0000-0000-0000-0000000000e1'
  ),
  '届かなかった知らせは、送り直す知らせに入らない'
);

-- 送ったあとに、届かなかったことの知らせが来た(IF-107)。
select lives_ok(
  $$ update public.sent_notifications set undelivered_at = now()
     where id = '20000000-0000-0000-0000-0000000000e2' $$,
  '送った知らせに、届かなかった日時を入れられる'
);

select throws_ok(
  $$ update public.sent_notifications set undelivered_at = now()
     where id = '20000000-0000-0000-0000-0000000000e3' $$,
  '23514',
  null,
  '送らないと決めた知らせに、届かなかった日時は入れられない'
);

-- create or replace のあとも、関数の権限が変わらない(AUTH-039〜AUTH-041、TST-036)。
select ok(
  has_function_privilege('service_role', 'public.notification_list_unsent(integer)', 'execute'),
  '送り直す知らせを選ぶ関数は、service_role から呼べる'
);
select ok(
  not has_function_privilege('anon', 'public.notification_list_unsent(integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.notification_list_unsent(integer)', 'execute'),
  '送り直す知らせを選ぶ関数は、anon と authenticated から呼べない'
);

select * from finish();
rollback;
