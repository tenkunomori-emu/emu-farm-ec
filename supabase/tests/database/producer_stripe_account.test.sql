-- 生産者の Stripe のアカウント(Issue #270)の関数を確かめる。
begin;
select plan(20);

-- 関数の権限(AUTH-039〜AUTH-041、TST-036)。
select ok(
  bool_and(
    has_function_privilege('service_role', f, 'execute')
    and not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('authenticated', f, 'execute')
  ),
  'アカウントがない生産者を選ぶ関数、ID を記録する関数、招待のリンクから生産者を探す関数は、service_role だけが呼べる'
)
from unnest(array[
  'public.producer_claim_pending_stripe_accounts(integer, uuid)',
  'public.producer_record_stripe_account(uuid, text)',
  'public.producer_find_by_invitation_token(bytea)'
]::regprocedure[]) f;

-- 用意:
--   生産者 P1(アカウントなし。最初に役割を付けた)、P2(アカウントなし)、P3(アカウントなし。役割が外れた)、
--   P4(アカウントあり)。
delete from public.login_sessions;
delete from public.sent_notifications;
delete from public.expiring_links;
delete from public.producers;
-- 表の統計を、行がないときのものにする。この統計では、PostgreSQL が、更新する表の行ごとに副問い合わせをやり直す
-- 実行の手順を選び、選ぶ部分が1回だけ評価されない作りだと、上限より多く選ばれる(下の「上限の数までしか選ばず」のテスト)。
analyze public.producers;
delete from public.producer_invitations;
delete from public.members;
delete from public.admins;
delete from auth.sessions;
delete from auth.users;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.com'),
  ('00000000-0000-0000-0000-000000000011', 'p1@example.com'),
  ('00000000-0000-0000-0000-000000000021', 'p2@example.com'),
  ('00000000-0000-0000-0000-000000000031', 'p3@example.com'),
  ('00000000-0000-0000-0000-000000000041', 'p4@example.com');
insert into public.admins (id, auth_user_id, role, removed_at) values
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'owner', null);
insert into public.members (id, auth_user_id, terms_agreed_at) values
  ('00000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000011', now()),
  ('00000000-0000-0000-0000-000000000022', '00000000-0000-0000-0000-000000000021', now()),
  ('00000000-0000-0000-0000-000000000032', '00000000-0000-0000-0000-000000000031', now()),
  ('00000000-0000-0000-0000-000000000042', '00000000-0000-0000-0000-000000000041', now());
insert into public.producer_invitations (id, email, invited_by_admin_id, accepted_at) values
  ('20000000-0000-0000-0000-000000000001', null, '00000000-0000-0000-0000-0000000000a2', now()),
  ('20000000-0000-0000-0000-000000000002', null, '00000000-0000-0000-0000-0000000000a2', now()),
  ('20000000-0000-0000-0000-000000000003', null, '00000000-0000-0000-0000-0000000000a2', now()),
  ('20000000-0000-0000-0000-000000000004', null, '00000000-0000-0000-0000-0000000000a2', now());
insert into public.producers (id, member_id, invitation_id, terms_agreed_at, stripe_account_id, removed_at, created_at) values
  ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000012',
   '20000000-0000-0000-0000-000000000001', now(), null, null, now() - interval '2 hours'),
  ('30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000022',
   '20000000-0000-0000-0000-000000000002', now(), null, null, now() - interval '1 hour'),
  ('30000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000032',
   '20000000-0000-0000-0000-000000000003', now(), null, now(), now() - interval '3 hours'),
  ('30000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000042',
   '20000000-0000-0000-0000-000000000004', now(), 'acct_existing', null, now() - interval '4 hours');

set local role service_role;

-- アカウントがない生産者を選ぶ(OPS-031、OPS-032)。
select set_eq(
  'select * from public.producer_claim_pending_stripe_accounts(10)',
  $$values ('30000000-0000-0000-0000-000000000001'::uuid), ('30000000-0000-0000-0000-000000000002'::uuid)$$,
  'アカウントがない生産者を選び、役割が外れた生産者とアカウントがある生産者は選ばない'
);
select is_empty(
  'select * from public.producer_claim_pending_stripe_accounts(10)',
  '5分以内に選ばれた生産者は、もう一度は選ばない(同じ処理が重なって動いたとき)'
);
reset role;
update public.producers set stripe_account_attempted_at = now() - interval '10 minutes'
where id = '30000000-0000-0000-0000-000000000001';
update public.producers set stripe_account_attempted_at = now() - interval '6 minutes'
where id = '30000000-0000-0000-0000-000000000002';
set local role service_role;
select results_eq(
  'select * from public.producer_claim_pending_stripe_accounts(1)',
  $$values ('30000000-0000-0000-0000-000000000001'::uuid)$$,
  '5分を過ぎた生産者は、また選ぶ。上限の数までしか選ばず、試した日時の古い生産者を先に選ぶ'
);
reset role;
update public.producers set stripe_account_attempted_at = now() - interval '1 day'
where id = '30000000-0000-0000-0000-000000000002';
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000051', 'p5@example.com');
insert into public.members (id, auth_user_id, terms_agreed_at) values
  ('00000000-0000-0000-0000-000000000052', '00000000-0000-0000-0000-000000000051', now());
insert into public.producer_invitations (id, email, invited_by_admin_id, accepted_at) values
  ('20000000-0000-0000-0000-000000000005', null, '00000000-0000-0000-0000-0000000000a2', now());
insert into public.producers (id, member_id, invitation_id, terms_agreed_at) values
  ('30000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000052',
   '20000000-0000-0000-0000-000000000005', now());
set local role service_role;
select results_eq(
  'select * from public.producer_claim_pending_stripe_accounts(1)',
  $$values ('30000000-0000-0000-0000-000000000005'::uuid)$$,
  '一度も試していない生産者を、試したことのある生産者より先に選ぶ(作れない生産者が残っても、後回しにならない)'
);

-- 生産者を指定して選ぶ。
reset role;
update public.producers set stripe_account_attempted_at = null
where id in ('30000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002');
set local role service_role;
select results_eq(
  $$select * from public.producer_claim_pending_stripe_accounts(10, '30000000-0000-0000-0000-000000000002')$$,
  $$values ('30000000-0000-0000-0000-000000000002'::uuid)$$,
  '生産者を指定したときは、その生産者だけを選ぶ'
);
select is_empty(
  $$select * from public.producer_claim_pending_stripe_accounts(10, '30000000-0000-0000-0000-000000000004')$$,
  '指定した生産者にアカウントがあるときは、選ばない'
);

-- 招待のリンクから、生産者を探す。
reset role;
insert into public.expiring_links (id, purpose, producer_invitation_id, token_hash, expires_at, used_at) values
  ('40000000-0000-0000-0000-000000000001', 'producer_invitation', '20000000-0000-0000-0000-000000000001', '\x01',
   now() + interval '1 hour', now());
set local role service_role;
select is(
  public.producer_find_by_invitation_token('\x01'),
  '30000000-0000-0000-0000-000000000001'::uuid,
  '招待のリンクの値から、その招待で役割を付けた生産者を返す'
);
select is(
  public.producer_find_by_invitation_token('\xff'),
  null,
  'リンクがないときは、null を返す'
);

-- ID を記録する。
select is(
  public.producer_record_stripe_account('30000000-0000-0000-0000-000000000001', 'acct_p1'),
  'recorded',
  'ID が空の生産者には、記録する'
);
select is(
  public.producer_record_stripe_account('30000000-0000-0000-0000-000000000001', 'acct_p1'),
  'already_recorded',
  '同じ ID をもう一度記録すると、already_recorded を返す(同じ処理が重なったとき。OPS-032)'
);
select is(
  public.producer_record_stripe_account('30000000-0000-0000-0000-000000000001', 'acct_other'),
  'conflict',
  '違う ID がすでにあるときは、conflict を返す'
);
select is(
  public.producer_record_stripe_account('30000000-0000-0000-0000-0000000000ff', 'acct_none'),
  'not_found',
  '生産者がないときは、not_found を返す'
);
select is(
  public.producer_record_stripe_account('30000000-0000-0000-0000-000000000003', 'acct_p3'),
  'recorded',
  '役割が外れた生産者にも、記録する(Stripe にできたアカウントの記録を失わないため)'
);
select throws_ok(
  $$select public.producer_record_stripe_account('30000000-0000-0000-0000-000000000002', 'cus_wrong')$$,
  'P0001',
  null,
  'Stripe のアカウントの ID の形でない値は、記録しない'
);
select throws_ok(
  $$select public.producer_record_stripe_account('30000000-0000-0000-0000-000000000002', null)$$,
  'P0001',
  null,
  'ID が空の値は、記録しない'
);

reset role;

select is(
  (select stripe_account_id from public.producers where id = '30000000-0000-0000-0000-000000000001'),
  'acct_p1',
  'conflict のあとも、最初に記録した ID のまま'
);
select is(
  (select stripe_account_id from public.producers where id = '30000000-0000-0000-0000-000000000002'),
  null,
  '形の正しくない値を渡した生産者の ID は、空のまま'
);

reset role;
update public.producers set stripe_account_attempted_at = null;
set local role service_role;
select set_eq(
  'select * from public.producer_claim_pending_stripe_accounts(10)',
  $$values ('30000000-0000-0000-0000-000000000002'::uuid), ('30000000-0000-0000-0000-000000000005'::uuid)$$,
  'ID を記録した生産者は、選ばれなくなる'
);
reset role;

select ok(
  not has_table_privilege('service_role', 'public.producers', 'update'),
  '生産者の表は、service_role から直接書き換えられないまま(書き込みは関数で行う)'
);

select * from finish();
rollback;
