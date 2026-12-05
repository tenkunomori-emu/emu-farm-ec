-- 生産者の Stripe のアカウントの状態(Issue #276)の関数を確かめる。
-- 知らせを送る条件(IF-083。同じ求めを何度も知らせない)は、このテストで決める(Issue #276 の完了の条件)。
begin;
select plan(49);

-- 関数の権限(AUTH-039〜AUTH-041、TST-036)。
select ok(
  bool_and(
    has_function_privilege('service_role', f, 'execute')
    and not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('authenticated', f, 'execute')
  ),
  '状態を書く関数と、突き合わせる生産者を選ぶ関数は、service_role だけが呼べる'
)
from unnest(array[
  'public.producer_sync_stripe_account(uuid, integer, boolean, boolean, uuid, timestamptz, boolean)',
  'public.producer_claim_stripe_account_checks(integer)'
]::regprocedure[]) f;

-- 用意:
--   P1(アカウントあり。役割あり。いちばん古い)、P2(アカウントあり。役割が外れた)、
--   P3(アカウントなし)、P4(アカウントあり。役割あり)。
delete from public.login_sessions;
delete from public.sent_notifications;
delete from public.expiring_links;
delete from public.producers;
-- 表の統計を、行がないときのものにする(Issue #274。選ぶ部分が1回だけ評価されることを、下の「上限の数」のテストで確かめる)。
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
   '20000000-0000-0000-0000-000000000001', now(), 'acct_p1', null, now() - interval '4 hours'),
  ('30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000022',
   '20000000-0000-0000-0000-000000000002', now(), 'acct_p2', now(), now() - interval '3 hours'),
  ('30000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000032',
   '20000000-0000-0000-0000-000000000003', now(), null, null, now() - interval '2 hours'),
  ('30000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000042',
   '20000000-0000-0000-0000-000000000004', now(), 'acct_p4', null, now() - interval '1 hour');

select results_eq(
  $$select stripe_payments_enabled, stripe_requirements_due, stripe_requirements_deadline, stripe_payouts_enabled,
      stripe_state_version, stripe_checked_at
    from public.producers where id = '30000000-0000-0000-0000-000000000001'$$,
  $$values (false, false, null::timestamptz, false, 0, null::timestamptz)$$,
  '役割を付けたときは、支払いの受け付けは無効で、求めも入金もない状態から始まる(「生産者のアカウント」の節)'
);

set local role service_role;

-- 書けないとき。
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-0000000000ff', 0, false, true,
    '50000000-0000-0000-0000-000000000001', null, false),
  'not_found',
  '生産者がないときは、not_found を返す'
);
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000003', 0, false, true,
    '50000000-0000-0000-0000-000000000002', null, false),
  'not_found',
  'Stripe のアカウントの ID がない生産者は、not_found を返す'
);
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', 5, false, true,
    '50000000-0000-0000-0000-000000000003', null, false),
  'conflict',
  '版の番号が、Stripe を読む前に読んだ版と違うときは、conflict を返す'
);
select throws_ok(
  $$select public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', 0, null, true,
    '50000000-0000-0000-0000-000000000004', null, false)$$,
  'P0001',
  null,
  '支払いの受け付けを空にして書くことはできない'
);
select throws_ok(
  $$select public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', null, false, true,
    '50000000-0000-0000-0000-000000000005')$$,
  'P0001',
  null,
  '版の番号を空にして書くことはできない(比べずに書かないため)'
);
reset role;
select results_eq(
  $$select stripe_requirements_due, stripe_state_version from public.producers
    where id = '30000000-0000-0000-0000-000000000001'$$,
  $$values (false, 0)$$,
  'conflict のときは、何も書かない'
);
select is(
  (select count(*)::integer from public.sent_notifications),
  0,
  'conflict と not_found のときは、知らせを記録しない'
);
set local role service_role;

-- アカウントを作った直後(求めがあり、期限の時刻がなく、支払いの受け付けも入金も有効でない)。
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', 0, false, true,
    '50000000-0000-0000-0000-000000000011', null, false),
  'notified',
  '求めが、ない状態からある状態に変わると、知らせる(アカウントを作った直後の、受け取りの登録を促す1通)'
);
reset role;
select results_eq(
  $$select kind, recipient_producer_id, sent_at from public.sent_notifications
    where id = '50000000-0000-0000-0000-000000000011'$$,
  $$values ('producer_stripe_requirements', '30000000-0000-0000-0000-000000000001'::uuid, null::timestamptz)$$,
  '知らせは、生産者を宛先にして、送る前のものとして記録する(IF-057、IF-105)'
);
select results_eq(
  $$select producer_id, payments_enabled, requirements_due, requirements_deadline, payouts_enabled
    from public.producer_stripe_notices where notification_id = '50000000-0000-0000-0000-000000000011'$$,
  $$values ('30000000-0000-0000-0000-000000000001'::uuid, false, true, null::timestamptz, false)$$,
  '知らせで伝える中身を、知らせを記録したときの状態のまま、同じ書き込みで記録する(送り直しでも同じ文面にするため。IF-105)'
);
select results_eq(
  $$select stripe_payments_enabled, stripe_requirements_due, stripe_requirements_deadline, stripe_payouts_enabled,
      stripe_state_version, stripe_checked_at is not null
    from public.producers where id = '30000000-0000-0000-0000-000000000001'$$,
  $$values (false, true, null::timestamptz, false, 1, true)$$,
  '読み直した状態を書き、版を上げ、読み直した日時を入れる'
);
set local role service_role;

select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', 1, false, true,
    '50000000-0000-0000-0000-000000000012', null, false),
  'synced',
  '同じ状態を読み直したときは、知らせない(Stripe の知らせが2回以上届いたとき、1日1回の突き合わせ)'
);
reset role;
select is(
  (select stripe_state_version from public.producers where id = '30000000-0000-0000-0000-000000000001'),
  2,
  '状態が変わらなくても、版を上げる(その間に古い状態を読んだ処理が、新しい状態を上書きしないため)'
);
set local role service_role;

-- 期限。
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', 2, false, true,
    '50000000-0000-0000-0000-000000000013', '2027-01-20 00:00:00+00', false),
  'notified',
  '求めがあり、期限が新しく付いたときは、知らせる'
);
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', 3, false, true,
    '50000000-0000-0000-0000-000000000014', '2027-01-20 00:00:00+00', false),
  'synced',
  '期限が変わらないときは、知らせない(求める情報だけが増えたとき、減ったときを含む)'
);
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', 4, false, true,
    '50000000-0000-0000-0000-000000000015', '2027-02-20 00:00:00+00', false),
  'synced',
  '期限が遅くなったときは、知らせない(期限の近い情報を出したあとに、残りの求めの期限になったとき)'
);
reset role;
select is(
  (select stripe_requirements_deadline from public.producers where id = '30000000-0000-0000-0000-000000000001'),
  '2027-02-20 00:00:00+00'::timestamptz,
  '期限が遅くなったときも、記録は書き換える'
);
set local role service_role;
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', 5, false, true,
    '50000000-0000-0000-0000-000000000016', '2027-01-25 00:00:00+00', false),
  'notified',
  '期限が早まったときは、知らせる'
);
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', 6, false, true,
    '50000000-0000-0000-0000-000000000017', null, false),
  'synced',
  '求めが残ったまま、期限の時刻がなくなったときは、知らせない'
);
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', 7, false, true,
    '50000000-0000-0000-0000-000000000018', '2027-03-01 00:00:00+00', false),
  'notified',
  '期限の時刻がない状態から、期限が付いたときは、知らせる'
);

-- 登録を終えた(支払いの受け付けが有効になる。TRN-035)。
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', 8, true, false,
    '50000000-0000-0000-0000-000000000021', '2027-03-01 00:00:00+00', null),
  'synced',
  '求めがなくなり、支払いの受け付けが有効になったときは、知らせない(TRN-035)'
);
reset role;
select results_eq(
  $$select stripe_payments_enabled, stripe_requirements_due, stripe_requirements_deadline, stripe_payouts_enabled
    from public.producers where id = '30000000-0000-0000-0000-000000000001'$$,
  $$values (true, false, null::timestamptz, false)$$,
  '求めがないときは、期限を渡しても記録しない。入金が Stripe の処理中(null)のときは、入金の記録を変えない'
);
set local role service_role;
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', 9, true, false,
    '50000000-0000-0000-0000-000000000022', null, true),
  'synced',
  '入金が有効になったときは、知らせない'
);
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', 10, true, false,
    '50000000-0000-0000-0000-000000000023'),
  'synced',
  '有効だった入金が Stripe の処理中(期限と入金を省いて呼ぶと null)になったときは、止まったと数えず、知らせない'
);
reset role;
select is(
  (select stripe_payouts_enabled from public.producers where id = '30000000-0000-0000-0000-000000000001'),
  true,
  '入金が Stripe の処理中のときは、有効のまま残す'
);
set local role service_role;

-- 入金が止まった。
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', 11, true, false,
    '50000000-0000-0000-0000-000000000031', null, false),
  'notified',
  '入金が、有効から止まった状態に変わったときは、知らせる'
);
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', 12, true, false,
    '50000000-0000-0000-0000-000000000032', null, false),
  'synced',
  '入金が止まったままのときは、もう一度は知らせない'
);
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', 13, true, false,
    '50000000-0000-0000-0000-000000000033', null, true),
  'synced',
  '止まった入金が戻ったときは、知らせない'
);

-- 支払いの受け付けが止まった(TRN-036)。同じ読み直しで、求めと期限も付いた。
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', 14, false, true,
    '50000000-0000-0000-0000-000000000041', '2027-04-01 00:00:00+00', false),
  'notified',
  '支払いの受け付けが、有効から無効に変わったときは、知らせる(TRN-036)'
);
reset role;
select is(
  (select count(*)::integer from public.sent_notifications where id::text like '50000000-0000-0000-0000-00000000004%'),
  1,
  '支払いの受け付けと入金が止まり、求めと期限が付いても、知らせは1通にする'
);
select results_eq(
  $$select stripe_payments_enabled, stripe_requirements_due, stripe_requirements_deadline, stripe_payouts_enabled
    from public.producers where id = '30000000-0000-0000-0000-000000000001'$$,
  $$values (false, true, '2027-04-01 00:00:00+00'::timestamptz, false)$$,
  '支払いの受け付けが止まったときは、状態と、比べる記録を、同じ書き込みで書く(TRN-036)'
);
select results_eq(
  $$select payments_enabled, requirements_due, requirements_deadline, payouts_enabled
    from public.producer_stripe_notices where notification_id = '50000000-0000-0000-0000-000000000041'$$,
  $$values (false, true, '2027-04-01 00:00:00+00'::timestamptz, false)$$,
  '知らせで伝える中身には、止まったものと、求めと期限が入る'
);
select is(
  (select count(*)::integer from public.producer_stripe_notices),
  (select count(*)::integer from public.sent_notifications where kind = 'producer_stripe_requirements'),
  '知らせで伝える中身は、Stripe の求めの知らせと1つずつ対応する'
);
set local role service_role;
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', 15, false, true,
    '50000000-0000-0000-0000-000000000042', '2027-04-01 00:00:00+00', false),
  'synced',
  '支払いの受け付けが止まったままのときは、もう一度は知らせない'
);
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000001', 16, true, false,
    '50000000-0000-0000-0000-000000000043', null, true),
  'synced',
  '求めがなくなり、止まっていたものが戻ったときは、知らせない'
);

-- 役割が外れた生産者。
select is(
  public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000002', 0, false, true,
    '50000000-0000-0000-0000-000000000051', null, false),
  'notified',
  '生産者の役割が外れた生産者にも、同じ決まりで知らせる(ADR-0012 の「影響とリスク」)'
);

-- 知らせの id を使い回したとき(同じ知らせを二重に記録しない)。
select throws_ok(
  $$select public.producer_sync_stripe_account('30000000-0000-0000-0000-000000000004', 0, false, true,
    '50000000-0000-0000-0000-000000000051', null, false)$$,
  '23505',
  null,
  '記録済みの知らせの id で知らせようとすると、書き込みごと失敗する'
);
reset role;
select is(
  (select stripe_state_version from public.producers where id = '30000000-0000-0000-0000-000000000004'),
  0,
  '知らせを記録できなかったときは、状態も書かない(同じ書き込みのため)'
);

-- 送った知らせの表の決まり。
select throws_ok(
  $$insert into public.sent_notifications (id, kind, recipient_member_id)
    values ('50000000-0000-0000-0000-000000000061', 'producer_stripe_requirements', '00000000-0000-0000-0000-000000000012')$$,
  '23514',
  null,
  'Stripe の求めの知らせの宛先は、生産者でなければならない'
);
select throws_ok(
  $$insert into public.sent_notifications (id, kind, recipient_producer_id)
    values ('50000000-0000-0000-0000-000000000062', 'already_registered', '30000000-0000-0000-0000-000000000001')$$,
  '23514',
  null,
  'ほかの種類の知らせの宛先には、生産者を使えない'
);
select throws_ok(
  $$update public.producers set stripe_requirements_deadline = now()
    where id = '30000000-0000-0000-0000-000000000004'$$,
  '23514',
  null,
  '求めがないのに、期限だけを持つことはできない'
);

-- 1日1回の突き合わせで読み直す生産者を選ぶ(OPS-041、OPS-031、OPS-032)。
update public.producers set stripe_checked_at = null;
update public.producers set stripe_checked_at = now() - interval '2 days'
where id = '30000000-0000-0000-0000-000000000001';
set local role service_role;
select results_eq(
  'select * from public.producer_claim_stripe_account_checks(1)',
  $$values ('30000000-0000-0000-0000-000000000004'::uuid)$$,
  '上限の数までしか選ばず、一度も読み直していない生産者を先に選ぶ'
);
select results_eq(
  'select * from public.producer_claim_stripe_account_checks(10)',
  $$values ('30000000-0000-0000-0000-000000000001'::uuid)$$,
  '5分以内に選んだ生産者は、もう一度は選ばず(同じ処理が重なって動いたとき)、役割が外れた生産者とアカウントがない生産者は選ばない'
);
reset role;
select ok(
  (select bool_and(stripe_checked_at > now() - interval '1 minute') from public.producers
   where id in ('30000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000004')),
  '選んだ生産者には、選んだ日時を入れる(読めない生産者が残っても、ほかの生産者が後回しにならない)'
);
select is(
  (select stripe_state_version from public.producers where id = '30000000-0000-0000-0000-000000000004'),
  0,
  '選んでも、版は上げない(選んだあとに読み直した結果が、conflict にならない)'
);

select ok(
  not has_table_privilege('service_role', 'public.producer_stripe_notices', 'insert')
  and not has_table_privilege('service_role', 'public.producer_stripe_notices', 'update'),
  '知らせで伝える中身の表は、service_role から直接書き込めない(書き込みは関数で行う)'
);
select ok(
  not has_table_privilege('service_role', 'public.producers', 'update'),
  '生産者の表は、service_role から直接書き換えられないまま(書き込みは関数で行う)'
);

select * from finish();
rollback;
