-- 招待への同意と、生産者の役割(Issue #269)の表と関数を確かめる。
-- ログインしている人の求めは、立場を authenticated にし、アクセストークンの中身(request.jwt.claims)を置いて確かめる。
begin;
select plan(54);

-- 表と関数の権限(AUTH-039〜AUTH-041、TST-036)。
select ok(
  not has_table_privilege('anon', 'public.producers', 'select, insert, update, delete')
  and not has_table_privilege('authenticated', 'public.producers', 'insert, update, delete'),
  '生産者の表は、anon から読み書きできず、authenticated から書き込めない(自分の行を読むことは、signed_in_reads.test.sql で確かめる)'
);
select ok(
  has_table_privilege('service_role', 'public.producers', 'select')
  and not has_table_privilege('service_role', 'public.producers', 'insert, update, delete'),
  '生産者の表は、service_role が読むだけで、書き込みは関数で行う'
);
select ok(
  bool_and(
    has_function_privilege('service_role', f, 'execute')
    and not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('authenticated', f, 'execute')
  ),
  'リンクを確かめる関数、同意の関数、新しいリンクを送らせる関数は、service_role だけが呼べる'
)
from unnest(array[
  'public.producer_check_invitation_link(bytea)',
  'public.producer_accept_invitation(bytea, uuid)',
  'public.producer_reissue_invitation_link(bytea, uuid, bytea, timestamptz, uuid)'
]::regprocedure[]) f;
select ok(
  bool_and(
    not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('authenticated', f, 'execute')
    and not has_function_privilege('service_role', f, 'execute')
  ),
  '中で使う関数は、データの口から呼べない'
)
from unnest(array[
  'public.producer_has_active_role(uuid)',
  'public.producer_is_producer_email(text)',
  'public.producer_invitation_status(uuid, uuid)'
]::regprocedure[]) f;

-- 用意:
--   オーナー O(a1。ログインを終えた a1)。
--   会員 M(d1、member@example.com。ログインの途中でない aal1 の d1)。招待 I1(使えるリンク \x01)。
--   生産者 P(e1、producer@example.com)。受けられた招待 E。まだ受けられていない招待 I8(リンク \x08)。
--   会員でない人 N(new@example.com)への招待 I2(使えるリンク \x02)。
--   期限を過ぎたリンクだけの招待 I3(\x03)。送り直しで使えなくしたリンク(\x41)と使えるリンク(\x42)を持つ招待 I4。
--   取り消された招待 I5(\x05)。オーナーのメールアドレスへの招待 I6(\x06。招待のあとに管理者のアカウントができたとき)。
--   会員のアカウントがないメールアドレスへの招待 I7(\x07)。
delete from public.login_sessions;
delete from public.sent_notifications;
delete from public.expiring_links;
delete from public.producers;
delete from public.producer_invitations;
delete from public.members;
delete from public.admins;
delete from auth.sessions;
delete from auth.users;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.com'),
  ('00000000-0000-0000-0000-0000000000d1', 'member@example.com'),
  ('00000000-0000-0000-0000-0000000000e1', 'producer@example.com');
insert into public.admins (id, auth_user_id, role, removed_at) values
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'owner', null);
insert into public.members (id, auth_user_id, terms_agreed_at) values
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d1', now()),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e1', now());
insert into auth.sessions (id, user_id, aal) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'aal2'),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', 'aal1');
insert into public.login_sessions (session_id, auth_user_id, second_factor_verified_at) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', now()),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', null);

insert into public.producer_invitations (id, email, invited_by_admin_id, accepted_at, cancelled_at) values
  ('20000000-0000-0000-0000-0000000000e3', null, '00000000-0000-0000-0000-0000000000a2', now(), null),
  ('20000000-0000-0000-0000-000000000001', 'member@example.com', '00000000-0000-0000-0000-0000000000a2', null, null),
  ('20000000-0000-0000-0000-000000000002', 'new@example.com', '00000000-0000-0000-0000-0000000000a2', null, null),
  ('20000000-0000-0000-0000-000000000003', 'expired@example.com', '00000000-0000-0000-0000-0000000000a2', null, null),
  ('20000000-0000-0000-0000-000000000004', 'superseded@example.com', '00000000-0000-0000-0000-0000000000a2', null, null),
  ('20000000-0000-0000-0000-000000000005', null, '00000000-0000-0000-0000-0000000000a2', null, now()),
  ('20000000-0000-0000-0000-000000000006', 'owner@example.com', '00000000-0000-0000-0000-0000000000a2', null, null),
  ('20000000-0000-0000-0000-000000000007', 'nomember@example.com', '00000000-0000-0000-0000-0000000000a2', null, null),
  ('20000000-0000-0000-0000-000000000008', 'producer@example.com', '00000000-0000-0000-0000-0000000000a2', null, null);
insert into public.producers (id, member_id, invitation_id, terms_agreed_at) values
  ('30000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000e2',
   '20000000-0000-0000-0000-0000000000e3', now());

insert into public.expiring_links (id, purpose, producer_invitation_id, token_hash, expires_at, used_at, revoked_at) values
  ('40000000-0000-0000-0000-0000000000e3', 'producer_invitation', '20000000-0000-0000-0000-0000000000e3', '\xe3',
   now() + interval '1 hour', now(), null),
  ('40000000-0000-0000-0000-000000000001', 'producer_invitation', '20000000-0000-0000-0000-000000000001', '\x01',
   now() + interval '1 hour', null, null),
  ('40000000-0000-0000-0000-000000000002', 'producer_invitation', '20000000-0000-0000-0000-000000000002', '\x02',
   now() + interval '1 hour', null, null),
  ('40000000-0000-0000-0000-000000000041', 'producer_invitation', '20000000-0000-0000-0000-000000000004', '\x41',
   now() + interval '1 hour', null, now()),
  ('40000000-0000-0000-0000-000000000042', 'producer_invitation', '20000000-0000-0000-0000-000000000004', '\x42',
   now() + interval '1 hour', null, null),
  ('40000000-0000-0000-0000-000000000005', 'producer_invitation', '20000000-0000-0000-0000-000000000005', '\x05',
   now() + interval '1 hour', null, now()),
  ('40000000-0000-0000-0000-000000000006', 'producer_invitation', '20000000-0000-0000-0000-000000000006', '\x06',
   now() + interval '1 hour', null, null),
  ('40000000-0000-0000-0000-000000000007', 'producer_invitation', '20000000-0000-0000-0000-000000000007', '\x07',
   now() + interval '1 hour', null, null),
  ('40000000-0000-0000-0000-000000000008', 'producer_invitation', '20000000-0000-0000-0000-000000000008', '\x08',
   now() + interval '1 hour', null, null);
insert into public.expiring_links (id, purpose, producer_invitation_id, token_hash, created_at, expires_at) values
  ('40000000-0000-0000-0000-000000000003', 'producer_invitation', '20000000-0000-0000-0000-000000000003', '\x03',
   now() - interval '2 hours', now() - interval '1 hour');

-- 招待を受ける画面を開いたときの、リンクの状態(SCR-032、AUTH-017、AUTH-018)。
select is(
  public.producer_check_invitation_link('\x01'),
  row('usable', 'member@example.com', true)::public.producer_invitation_link_check,
  '会員のメールアドレスへの招待の使えるリンクは、usable で、会員がいることを返す'
);
select is(
  public.producer_check_invitation_link('\x02'),
  row('usable', 'new@example.com', false)::public.producer_invitation_link_check,
  '会員でないメールアドレスへの招待の使えるリンクは、usable で、会員がいないことを返す'
);
select is((public.producer_check_invitation_link('\x03')).status, 'expired',
  '期限を過ぎ、ほかに使えるリンクもない招待は、expired(新しいリンクを送らせられる。FR-229)');
select is((public.producer_check_invitation_link('\x41')).status, 'superseded',
  '使えなくしたリンクでも、その招待に使えるリンクがあれば、superseded');
select is((public.producer_check_invitation_link('\x05')).status, 'cancelled',
  '取り消された招待のリンクは、cancelled(FR-233)');
select is((public.producer_check_invitation_link('\x06')).status, 'refused',
  '管理者のアカウントのメールアドレスになった招待は、refused(FR-243)');
select is((public.producer_check_invitation_link('\x08')).status, 'refused',
  'すでに生産者の会員のメールアドレスへの招待は、refused(ENT-005)');
select is((public.producer_check_invitation_link('\xe3')).status, 'used',
  '受けられた招待のリンクは、used(FR-217)');
select is((public.producer_check_invitation_link('\xff')).status, 'not_found',
  'ないリンクは、not_found');
select is(public.producer_check_invitation_link('\x03'),
  row('expired', null, null)::public.producer_invitation_link_check,
  'usable でないときは、メールアドレスを返さない');

-- 2段階認証が要るか(FR-147、AUTH-013)と、退会できるか(TRN-041)。
select ok(public.account_requires_second_factor('00000000-0000-0000-0000-0000000000e1'),
  '役割が外れていない生産者の会員は、2段階認証が要る');
select ok(not public.account_requires_second_factor('00000000-0000-0000-0000-0000000000d1'),
  '生産者でない会員は、2段階認証が要らない');
select ok(not public.account_withdrawal_allowed('00000000-0000-0000-0000-0000000000e2'),
  '役割が外れていない生産者の会員は、退会できない');
select ok(public.account_withdrawal_allowed('00000000-0000-0000-0000-0000000000d2'),
  '生産者でない会員は、退会できる');

-- すでに生産者の会員のメールアドレスには、招待を送らない(ENT-005。Issue #267 の「補足」)。
select is(
  public.producer_send_invitation('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    ' Producer@Example.com ', '40000000-0000-0000-0000-0000000000f1', '\xf1', now() + interval '1 hour',
    '50000000-0000-0000-0000-0000000000f1'),
  'already_producer',
  '生産者の会員のメールアドレスに送ると、already_producer'
);
select is(
  public.producer_resend_invitation('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    '20000000-0000-0000-0000-000000000008', '40000000-0000-0000-0000-0000000000f2', '\xf2', now() + interval '1 hour',
    '50000000-0000-0000-0000-0000000000f2'),
  'already_producer',
  '生産者の会員のメールアドレスの招待を送り直すと、already_producer'
);
select is(
  (select count(*)::int from public.expiring_links where id in (
    '40000000-0000-0000-0000-0000000000f1', '40000000-0000-0000-0000-0000000000f2')),
  0,
  'already_producer のときは、リンクを作らない'
);

-- 同意を受け付けないとき(FR-217、FR-218、FR-233、FR-243)。役割は付かず、会員も作られない。
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f7', 'nomember@example.com');
select is(public.producer_accept_invitation('\x03', null), 'expired', '期限を過ぎたリンクでは、同意できない');
select is(public.producer_accept_invitation('\x41', null), 'superseded', '使えなくしたリンクでは、同意できない');
select is(public.producer_accept_invitation('\x05', null), 'cancelled', '取り消された招待では、同意できない');
select is(public.producer_accept_invitation('\x06', null), 'refused',
  '管理者のアカウントのメールアドレスになった招待では、同意できない');
select is(public.producer_accept_invitation('\xff', null), 'not_found', 'ないリンクでは、同意できない');
select is(public.producer_accept_invitation('\x07', null), 'path_changed',
  '会員がいないメールアドレスで、アカウントを渡さずに呼ぶと、path_changed');
select is(public.producer_accept_invitation('\x07', '00000000-0000-0000-0000-0000000000d1'), 'invalid_account',
  '招待のメールアドレスと違うアカウントを渡すと、invalid_account');
select is(public.producer_accept_invitation('\x01', '00000000-0000-0000-0000-0000000000d1'), 'invalid_account',
  'すでに会員を指しているアカウントを渡すと、invalid_account');
select is(public.producer_accept_invitation('\x06', '00000000-0000-0000-0000-0000000000a1'), 'refused',
  '管理者のアカウントを渡しても、管理者のメールアドレスの招待は refused');
select is(
  (select count(*)::int from public.producers),
  1,
  '同意を受け付けないときは、生産者の行を作らない'
);
select is(
  (select count(*)::int from public.members where auth_user_id = '00000000-0000-0000-0000-0000000000f7'),
  0,
  '同意を受け付けないときは、会員を作らない'
);

-- 退会した会員のアカウントは、会員のアカウントとして扱わない(FR-206)。退会の書き込みのあと、アカウントがまだ消えていない間は、
-- そのアカウントに役割を付けず、会員のアカウントがない人の同意としても、そのアカウントを使わない。
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'withdrawn@example.com');
insert into public.members (id, auth_user_id, terms_agreed_at, withdrawn_at) values
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c1', now(), now());
insert into public.producer_invitations (id, email, invited_by_admin_id) values
  ('20000000-0000-0000-0000-000000000009', 'withdrawn@example.com', '00000000-0000-0000-0000-0000000000a2');
insert into public.expiring_links (id, purpose, producer_invitation_id, token_hash, expires_at) values
  ('40000000-0000-0000-0000-000000000009', 'producer_invitation', '20000000-0000-0000-0000-000000000009', '\x09',
   now() + interval '1 hour');
select is(
  public.producer_check_invitation_link('\x09'),
  row('usable', 'withdrawn@example.com', false)::public.producer_invitation_link_check,
  '退会した会員のメールアドレスへの招待は、会員がいないものとして返す(FR-206)'
);
select is(public.producer_accept_invitation('\x09'), 'path_changed',
  '退会した会員のアカウントには、生産者の役割を付けない(FR-206)');
select is(public.producer_accept_invitation('\x09', '00000000-0000-0000-0000-0000000000c1'), 'invalid_account',
  '退会した会員を指しているアカウントを渡しても、会員にしない(FR-206)');

-- 会員のアカウントがない人の同意(FR-003、FR-255)。Next.js のアプリが作ったアカウントを渡す。
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b9', 'new@example.com');
select is(public.producer_accept_invitation('\x02', '00000000-0000-0000-0000-0000000000b9'), 'accepted',
  '会員でない人が同意すると、accepted');
select ok(
  exists (
    select 1
    from public.members m
    join public.producers p on p.member_id = m.id
    where m.auth_user_id = '00000000-0000-0000-0000-0000000000b9'
      and m.withdrawn_at is null
      and p.invitation_id = '20000000-0000-0000-0000-000000000002'
      and p.application_fee_percent = 15.00
      and p.stripe_account_id is null
      and p.removed_at is null
  ),
  '会員が作られ、生産者の役割が付き、アプリケーション手数料の率は15%で、Stripe のアカウントはまだない'
);
select ok(
  exists (
    select 1 from public.producer_invitations
    where id = '20000000-0000-0000-0000-000000000002' and accepted_at is not null and email is null
  )
  and exists (select 1 from public.expiring_links where id = '40000000-0000-0000-0000-000000000002' and used_at is not null),
  '招待は受けられたものになり、メールアドレスが消え、リンクは使ったものになる'
);
select is(public.producer_accept_invitation('\x02', '00000000-0000-0000-0000-0000000000b9'), 'used',
  '一度使ったリンクでは、もう同意できない(FR-217)');

-- 会員のアカウントがある人の同意(FR-002、FR-253)。
select is(public.producer_accept_invitation('\x01', null), 'accepted', '会員が同意すると、accepted');
select ok(
  exists (
    select 1 from public.producers
    where member_id = '00000000-0000-0000-0000-0000000000d2' and invitation_id = '20000000-0000-0000-0000-000000000001'
  ),
  'その会員に、生産者の役割が付く'
);
select ok(
  exists (
    select 1
    from public.producer_profiles pp
    join public.producers p on p.id = pp.producer_id
    where p.member_id = '00000000-0000-0000-0000-0000000000d2'
      and pp.seller_type is null and pp.display_name is null and pp.shipping_prefecture_code is null
  ),
  '役割が付くと、公開の情報の行が、項目が空のまま作られる(Issue #326)'
);
select ok(
  not exists (select 1 from auth.sessions where user_id = '00000000-0000-0000-0000-0000000000d1')
  and not exists (select 1 from public.login_sessions where auth_user_id = '00000000-0000-0000-0000-0000000000d1'),
  '役割が付くと、その会員のログインの状態を、Supabase の認証とサイトの両方から消す(FR-253)'
);
select ok(public.account_requires_second_factor('00000000-0000-0000-0000-0000000000d1'),
  '役割が付いた会員は、2段階認証が要る');

-- 役割が付いた会員は、2段階目を終えるまで、ログインを終えたことにならない(AUTH-013)。
insert into auth.sessions (id, user_id, aal) values
  ('10000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d1', 'aal1'),
  ('10000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000d1', 'aal2');
insert into public.login_sessions (session_id, auth_user_id, second_factor_verified_at) values
  ('10000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d1', null),
  ('10000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000d1', now());

create temporary table checks (label text, current_id uuid) on commit drop;
grant all on checks to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000d1", "session_id": "10000000-0000-0000-0000-0000000000d2", "role": "authenticated", "aal": "aal1"}';
insert into checks select 'aal1', public.account_current_member_id();
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000d1", "session_id": "10000000-0000-0000-0000-0000000000d3", "role": "authenticated", "aal": "aal2"}';
insert into checks select 'aal2', public.account_current_member_id();
reset role;
select is((select current_id from checks where label = 'aal1'), null,
  '2段階目を終えていない生産者の会員は、求めのたびの確かめで、会員として受け付けない');
select is((select current_id from checks where label = 'aal2'), '00000000-0000-0000-0000-0000000000d2'::uuid,
  '2段階目を終えた生産者の会員は、会員として受け付ける');

-- 生産者の役割を持つ会員の退会(TRN-041)。2段階目を終えていないログインの状態では書き込まず、終えていても退会できない。
select is(
  public.account_withdraw_member('10000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d1', '\xd1'),
  'rejected',
  '2段階目を終えていない(aal2 でない)ログインの状態では、退会の書き込みは rejected'
);
select is(
  public.account_withdraw_member('10000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000d1', '\xd1'),
  'not_allowed',
  '2段階目を終えたログインの状態でも、生産者の役割を持つ会員は退会できない'
);

-- 期限の過ぎたリンクのページから、新しいリンクを送らせる(FR-229、FR-233、FR-256、AUTH-018)。
select is(
  public.producer_reissue_invitation_link('\x03', '40000000-0000-0000-0000-0000000000c3', '\xc3',
    now() + interval '1 hour', '50000000-0000-0000-0000-0000000000c3'),
  'sent',
  '期限を過ぎ、使えるリンクがない招待には、新しいリンクを送る'
);
select ok(
  exists (
    select 1
    from public.expiring_links l
    join public.sent_notifications n on n.recipient_link_id = l.id
    where l.id = '40000000-0000-0000-0000-0000000000c3'
      and l.producer_invitation_id = '20000000-0000-0000-0000-000000000003'
      and n.id = '50000000-0000-0000-0000-0000000000c3'
      and n.kind = 'producer_invitation'
  ),
  '新しいリンクと、招待のメール(IF-090)の知らせを、同じ招待に作る'
);
select is(
  public.producer_reissue_invitation_link('\x03', '40000000-0000-0000-0000-0000000000c4', '\xc4',
    now() + interval '1 hour', '50000000-0000-0000-0000-0000000000c4'),
  'superseded',
  '使えるリンクがあるときは、古いリンクから押しても送らない'
);
select is(
  public.producer_reissue_invitation_link('\x42', '40000000-0000-0000-0000-0000000000c5', '\xc5',
    now() + interval '1 hour', '50000000-0000-0000-0000-0000000000c5'),
  'usable',
  '使えるリンクからは、送らない'
);
select is(
  array[
    public.producer_reissue_invitation_link('\x05', '40000000-0000-0000-0000-0000000000c6', '\xc6',
      now() + interval '1 hour', '50000000-0000-0000-0000-0000000000c6'),
    public.producer_reissue_invitation_link('\x06', '40000000-0000-0000-0000-0000000000c7', '\xc7',
      now() + interval '1 hour', '50000000-0000-0000-0000-0000000000c7'),
    public.producer_reissue_invitation_link('\x01', '40000000-0000-0000-0000-0000000000c8', '\xc8',
      now() + interval '1 hour', '50000000-0000-0000-0000-0000000000c8')
  ],
  array['cancelled', 'refused', 'used'],
  '取り消された招待、受けられない招待、受けられた招待には、新しいリンクを送らない(FR-233、FR-256)'
);
select is(
  (select count(*)::int from public.expiring_links where id in (
    '40000000-0000-0000-0000-0000000000c4', '40000000-0000-0000-0000-0000000000c5',
    '40000000-0000-0000-0000-0000000000c6', '40000000-0000-0000-0000-0000000000c7',
    '40000000-0000-0000-0000-0000000000c8')),
  0,
  '送らないときは、リンクを作らない'
);

select * from finish();
rollback;
