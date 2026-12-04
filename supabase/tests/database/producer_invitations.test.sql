-- 生産者の招待(Issue #267)の表と関数を確かめる。
-- ログインしている人の求めは、立場を authenticated にし、アクセストークンの中身(request.jwt.claims)を置いて確かめる。
begin;
select plan(47);

-- 表と関数の権限(AUTH-039〜AUTH-041、TST-036)。
select ok(
  not has_table_privilege('anon', 'public.producer_invitations', 'select, insert, update, delete')
  and not has_table_privilege('authenticated', 'public.producer_invitations', 'select, insert, update, delete'),
  '生産者の招待の表は、anon と authenticated から読み書きできない'
);
select ok(
  has_table_privilege('service_role', 'public.producer_invitations', 'select, insert, update')
  and not has_table_privilege('service_role', 'public.producer_invitations', 'delete'),
  '生産者の招待の表は、service_role が読み、作り、変えられ、消せない'
);
select ok(
  bool_and(
    has_function_privilege('service_role', f, 'execute')
    and not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('authenticated', f, 'execute')
  ),
  '招待を送る関数、送り直す関数、取り消す関数は、service_role だけが呼べる'
)
from unnest(array[
  'public.producer_send_invitation(uuid, uuid, text, uuid, bytea, timestamptz, uuid)',
  'public.producer_resend_invitation(uuid, uuid, uuid, uuid, bytea, timestamptz, uuid)',
  'public.producer_cancel_invitation(uuid, uuid, uuid)'
]::regprocedure[]) f;
select ok(
  has_function_privilege('authenticated', 'public.producer_list_open_invitations()', 'execute')
  and not has_function_privilege('anon', 'public.producer_list_open_invitations()', 'execute')
  and not has_function_privilege('service_role', 'public.producer_list_open_invitations()', 'execute'),
  '招待の一覧の関数は、authenticated だけが呼べる'
);
select ok(
  bool_and(
    not has_function_privilege('anon', f, 'execute')
    and not has_function_privilege('authenticated', f, 'execute')
    and not has_function_privilege('service_role', f, 'execute')
  ),
  '中で使う関数は、データの口から呼べない'
)
from unnest(array[
  'public.producer_lock_signed_in_admin(uuid, uuid)',
  'public.producer_is_admin_email(text)',
  'public.producer_issue_invitation_link(uuid, uuid, bytea, timestamptz, uuid)'
]::regprocedure[]) f;

-- 用意: オーナー O(ログインを終えた a1、ログインの途中 a2)、スタッフ S(ログインを終えた b1)、外したスタッフ R、会員 M(d1)。
delete from public.login_sessions;
delete from public.sent_notifications;
delete from public.expiring_links;
delete from public.producer_invitations;
delete from public.members;
delete from public.admins;
delete from auth.sessions;
delete from auth.users;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.com'),
  ('00000000-0000-0000-0000-0000000000b1', 'staff@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'removed@example.com'),
  ('00000000-0000-0000-0000-0000000000d1', 'member@example.com');
insert into public.admins (id, auth_user_id, role, removed_at) values
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'owner', null),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', 'staff', null),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c1', 'staff', now());
insert into public.members (id, auth_user_id, terms_agreed_at) values
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d1', now());
insert into auth.sessions (id, user_id, aal) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'aal2'),
  ('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'aal1'),
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', 'aal2'),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', 'aal1');
insert into public.login_sessions (session_id, auth_user_id, second_factor_verified_at) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', now()),
  ('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', null),
  ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', now()),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', null);

-- 送る: ログインを終えた管理者でない画面からは、送らない(SYS-018)。
select is(
  public.producer_send_invitation('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1',
    'farmer@example.com', '20000000-0000-0000-0000-000000000001', '\x01', now() + interval '1 hour',
    '30000000-0000-0000-0000-000000000001'),
  'rejected',
  'ログインの途中の管理者の画面からは、招待を送らない'
);
select is(
  public.producer_send_invitation('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1',
    'farmer@example.com', '20000000-0000-0000-0000-000000000001', '\x01', now() + interval '1 hour',
    '30000000-0000-0000-0000-000000000001'),
  'rejected',
  '会員の画面からは、招待を送らない'
);
select is(
  public.producer_send_invitation('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1',
    'farmer@example.com', '20000000-0000-0000-0000-000000000001', '\x01', now() + interval '1 hour',
    '30000000-0000-0000-0000-000000000001'),
  'rejected',
  'ほかの人のログインの状態では、招待を送らない'
);
select is(
  (select count(*)::integer from public.producer_invitations),
  0,
  '断ったときは、招待を作らない'
);

-- 送る: 管理者のアカウントのメールアドレスには送らない(FR-004)。大文字と前後の空白は、そろえて比べる。
select is(
  public.producer_send_invitation('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    ' Staff@Example.com ', '20000000-0000-0000-0000-000000000001', '\x01', now() + interval '1 hour',
    '30000000-0000-0000-0000-000000000001'),
  'admin_email',
  '管理者のアカウントのメールアドレスには、招待を送らない(FR-004)'
);
select ok(
  not exists (select 1 from public.producer_invitations)
  and not exists (select 1 from public.expiring_links)
  and not exists (select 1 from public.sent_notifications),
  '管理者のメールアドレスのときは、招待もリンクも知らせも作らない(FR-004)'
);

-- 送る: 招待を作り、リンクと知らせを同じ書き込みで作る(FR-001、IF-090)。招待は、送った管理者を指す(AUTH-036)。
select is(
  public.producer_send_invitation('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    ' Farmer@Example.com ', '20000000-0000-0000-0000-000000000001', '\x01', now() + interval '1 hour',
    '30000000-0000-0000-0000-000000000001'),
  'sent',
  'ログインを終えた管理者は、招待を送れる(FR-001)'
);
select results_eq(
  $$select email, invited_by_admin_id, accepted_at, cancelled_at from public.producer_invitations$$,
  $$values ('farmer@example.com'::text, '00000000-0000-0000-0000-0000000000a2'::uuid, null::timestamptz, null::timestamptz)$$,
  '招待は、小文字にそろえたメールアドレスと、送った管理者の1件を持つ(AUTH-036)'
);
select results_eq(
  $$select l.purpose, l.auth_user_id, l.producer_invitation_id = i.id
    from public.expiring_links l cross join public.producer_invitations i
    where l.id = '20000000-0000-0000-0000-000000000001'$$,
  $$values ('producer_invitation'::text, null::uuid, true)$$,
  'リンクは、アカウントではなく、招待を指す'
);
select results_eq(
  $$select kind, recipient_link_id from public.sent_notifications$$,
  $$values ('producer_invitation'::text, '20000000-0000-0000-0000-000000000001'::uuid)$$,
  '知らせは、リンクを宛先にして、送る前のものとして記録する(IF-090、IF-105)'
);

-- 送り直す: 招待は1つのまま、前のリンクを使えなくし、新しいリンクだけが使える(FR-219、FR-249)。
-- スタッフも送れる。招待した管理者は、最初に送った管理者のままである。
select is(
  public.producer_send_invitation('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1',
    'farmer@example.com', '20000000-0000-0000-0000-000000000002', '\x02', now() + interval '1 hour',
    '30000000-0000-0000-0000-000000000002'),
  'sent',
  'スタッフも、招待を送れる'
);
select results_eq(
  $$select count(*)::integer, min(invited_by_admin_id::text) from public.producer_invitations$$,
  $$values (1, '00000000-0000-0000-0000-0000000000a2')$$,
  '送り直しでは、招待を新しく作らず、招待した管理者も変えない'
);
select isnt(
  (select revoked_at from public.expiring_links where id = '20000000-0000-0000-0000-000000000001'),
  null,
  '送り直すと、前のリンクは使えなくなる(FR-219、FR-249)'
);
select is(
  (select revoked_at from public.expiring_links where id = '20000000-0000-0000-0000-000000000002'),
  null,
  '送り直した新しいリンクは、使える'
);
select is(
  (select count(*)::integer from public.sent_notifications where kind = 'producer_invitation'),
  2,
  '送り直すと、新しいリンクの知らせを記録する'
);

-- 使える状態のリンクは、1つの招待に1つだけである(AUTH-018)。
select throws_ok(
  $$insert into public.expiring_links (id, purpose, producer_invitation_id, token_hash, expires_at)
    select '20000000-0000-0000-0000-0000000000ff', 'producer_invitation', id, '\xff', now() + interval '1 hour'
    from public.producer_invitations$$,
  '23505',
  null,
  '1つの招待に、使える状態のリンクを2つ作れない'
);
-- リンクの指す先の決まり。
select throws_ok(
  $$insert into public.expiring_links (id, purpose, token_hash, expires_at)
    values ('20000000-0000-0000-0000-0000000000fe', 'producer_invitation', '\xfe', now() + interval '1 hour')$$,
  '23514',
  null,
  '招待のリンクは、招待を指さなければ作れない'
);
select throws_ok(
  $$insert into public.expiring_links (id, purpose, auth_user_id, producer_invitation_id, token_hash, expires_at)
    select '20000000-0000-0000-0000-0000000000fd', 'password_reset', '00000000-0000-0000-0000-0000000000d1', id, '\xfd',
      now() + interval '1 hour'
    from public.producer_invitations$$,
  '23514',
  null,
  'アカウントを指すリンクは、招待を指せない'
);
-- まだ受けられていない招待は、1つのメールアドレスに1つだけである。
select throws_ok(
  $$insert into public.producer_invitations (email, invited_by_admin_id)
    values ('farmer@example.com', '00000000-0000-0000-0000-0000000000a2')$$,
  '23505',
  null,
  '同じメールアドレスに、まだ受けられていない招待を2つ作れない'
);
select throws_ok(
  $$insert into public.producer_invitations (email, invited_by_admin_id)
    values ('Other@example.com', '00000000-0000-0000-0000-0000000000a2')$$,
  '23514',
  null,
  'そろえていないメールアドレスは、持てない'
);

-- 外したスタッフのメールアドレスには、送れる(FR-205)。
select is(
  public.producer_send_invitation('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    'removed@example.com', '20000000-0000-0000-0000-000000000003', '\x03', now() + interval '1 hour',
    '30000000-0000-0000-0000-000000000003'),
  'sent',
  '外したスタッフのメールアドレスには、招待を送れる(FR-205)'
);

-- 一覧(SCR-047。FR-230): ログインを終えた管理者だけが読め、最後に送った順に返す。
-- 1つの書き込みの中では now() が同じ値のため、リンクを作った日時をずらして確かめる。
update public.expiring_links set created_at = now() - interval '2 minutes'
where id = '20000000-0000-0000-0000-000000000001';
update public.expiring_links set created_at = now() - interval '1 minute'
where id = '20000000-0000-0000-0000-000000000002';
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000a1", "role": "authenticated", "aal": "aal2"}';
select results_eq(
  $$select email from public.producer_list_open_invitations()$$,
  $$values ('removed@example.com'::text), ('farmer@example.com'::text)$$,
  'ログインを終えた管理者は、まだ受けられていない招待を、最後に送った順に読める(FR-230)'
);
select results_eq(
  $$select last_sent_at from public.producer_list_open_invitations() where email = 'farmer@example.com'$$,
  $$values (now() - interval '1 minute')$$,
  '一覧の最後に送った日時は、その招待の新しいリンクの日時である'
);
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000a2", "role": "authenticated", "aal": "aal1"}';
select is_empty(
  $$select * from public.producer_list_open_invitations()$$,
  'ログインの途中の管理者は、一覧を読めない'
);
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000d1", "session_id": "10000000-0000-0000-0000-0000000000d1", "role": "authenticated"}';
select is_empty(
  $$select * from public.producer_list_open_invitations()$$,
  '会員は、一覧を読めない'
);
reset role;

-- 取り消す(FR-231)。
select is(
  public.producer_cancel_invitation('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1',
    (select id from public.producer_invitations where email = 'farmer@example.com')),
  'rejected',
  '会員の画面からは、招待を取り消せない'
);
select is(
  public.producer_cancel_invitation('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1',
    (select id from public.producer_invitations where email = 'farmer@example.com')),
  'rejected',
  'ログインの途中の管理者の画面からは、招待を取り消せない'
);

create temporary table farmer_invitation as
  select id from public.producer_invitations where email = 'farmer@example.com';

select is(
  public.producer_cancel_invitation('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1',
    (select id from farmer_invitation)),
  'cancelled',
  '管理者は、まだ受けられていない招待を取り消せる(FR-231)'
);
select results_eq(
  $$select email, cancelled_at is not null from public.producer_invitations where id = (select id from farmer_invitation)$$,
  $$values (null::text, true)$$,
  '取り消すと、取り消した日時を入れ、招待されたメールアドレスを消す'
);
select ok(
  not exists (
    select 1 from public.expiring_links
    where producer_invitation_id = (select id from farmer_invitation)
      and used_at is null and revoked_at is null
  ),
  '取り消すと、その招待のリンクは使えなくなる'
);
select is(
  (select count(*)::integer from public.expiring_links where producer_invitation_id = (select id from farmer_invitation)),
  2,
  '取り消しても、招待のリンクの記録は残す(AUTH-018)'
);
select is(
  public.producer_cancel_invitation('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    (select id from farmer_invitation)),
  'not_open',
  '取り消した招待は、もう一度取り消せない'
);

-- 一覧の行からの送り直し(FR-219、FR-231)。取り消した招待は、古い一覧から送り直しても、作り直さない。
select is(
  public.producer_resend_invitation('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    (select id from farmer_invitation), '20000000-0000-0000-0000-000000000005', '\x05', now() + interval '1 hour',
    '30000000-0000-0000-0000-000000000005'),
  'not_open',
  '取り消した招待は、一覧の行から送り直せない(FR-231)'
);
select ok(
  not exists (select 1 from public.producer_invitations where email = 'farmer@example.com')
  and not exists (select 1 from public.expiring_links where id = '20000000-0000-0000-0000-000000000005')
  and not exists (select 1 from public.sent_notifications where id = '30000000-0000-0000-0000-000000000005'),
  '取り消した招待の送り直しでは、招待もリンクも知らせも作らない'
);

-- 受けられた招待は取り消せない(受けるのは「招待への同意と、生産者の役割」で作るため、行を直接変えて確かめる)。
update public.producer_invitations
set accepted_at = now(), email = null
where email = 'removed@example.com';
select is(
  public.producer_cancel_invitation('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    (select id from public.producer_invitations where accepted_at is not null)),
  'not_open',
  '受けられた招待は、取り消せない(FR-231)'
);

-- 取り消したあとに同じメールアドレスに送ると、新しい招待を作る。
select is(
  public.producer_send_invitation('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    'farmer@example.com', '20000000-0000-0000-0000-000000000004', '\x04', now() + interval '1 hour',
    '30000000-0000-0000-0000-000000000004'),
  'sent',
  '取り消したあとも、同じメールアドレスに招待を送れる'
);
select isnt(
  (select id from public.producer_invitations where email = 'farmer@example.com'),
  (select id from farmer_invitation),
  '取り消したあとに送ると、新しい招待を作る'
);

-- 一覧の行から送り直すと、同じ招待に新しいリンクを出し、前のリンクを使えなくする(FR-219、FR-249)。
select is(
  public.producer_resend_invitation('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1',
    (select id from public.producer_invitations where email = 'farmer@example.com'),
    '20000000-0000-0000-0000-000000000006', '\x06', now() + interval '1 hour', '30000000-0000-0000-0000-000000000006'),
  'rejected',
  '会員の画面からは、招待を送り直せない'
);
select is(
  public.producer_resend_invitation('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1',
    (select id from public.producer_invitations where email = 'farmer@example.com'),
    '20000000-0000-0000-0000-000000000006', '\x06', now() + interval '1 hour', '30000000-0000-0000-0000-000000000006'),
  'sent',
  'まだ受けられていない招待は、一覧の行から送り直せる(FR-219)'
);
select results_eq(
  $$select id, revoked_at is null from public.expiring_links
    where producer_invitation_id = (select id from public.producer_invitations where email = 'farmer@example.com')
    order by id$$,
  $$values ('20000000-0000-0000-0000-000000000004'::uuid, false), ('20000000-0000-0000-0000-000000000006'::uuid, true)$$,
  '一覧の行から送り直すと、前のリンクは使えなくなり、新しいリンクだけが使える(FR-219、FR-249)'
);

-- 招待を送ったあとに、そのメールアドレスで管理者のアカウントが作られたときは、送り直さない(FR-243)。
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e1', 'farmer@example.com');
insert into public.admins (id, auth_user_id, role) values
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e1', 'staff');
select is(
  public.producer_resend_invitation('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
    (select id from public.producer_invitations where email = 'farmer@example.com'),
    '20000000-0000-0000-0000-000000000007', '\x07', now() + interval '1 hour', '30000000-0000-0000-0000-000000000007'),
  'admin_email',
  '招待のあとに管理者のアカウントになったメールアドレスには、送り直さない(FR-243)'
);
delete from public.admins where id = '00000000-0000-0000-0000-0000000000e2';
delete from auth.users where id = '00000000-0000-0000-0000-0000000000e1';

-- 受けられた招待と取り消された招待は、一覧に出ない(FR-230)。
create temporary table open_invitation as
  select id from public.producer_invitations where email = 'farmer@example.com';
grant select on open_invitation to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-0000000000a1", "session_id": "10000000-0000-0000-0000-0000000000a1", "role": "authenticated", "aal": "aal2"}';
select results_eq(
  $$select invitation_id from public.producer_list_open_invitations()$$,
  $$select id from open_invitation$$,
  '一覧には、受けられた招待と取り消された招待を出さない'
);
reset role;

select * from finish();
rollback;
