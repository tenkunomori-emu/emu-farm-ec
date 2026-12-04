-- 招待への同意と、生産者の役割(Issue #269)で使う表と関数。
-- 招待された本人が、招待を受ける画面(SCR-032)で生産者向けの利用規約に同意すると、生産者の役割を付ける(TRN-034、FR-002)。
-- 会員のアカウントがなければ、同意のときに作る(FR-003)。生産者の Stripe のアカウントは、Issue #270 で作る。
-- 作りの決定は、Issue #269 の「補足」にある。

-- 生産者(ENT-005)。データを持つのは「生産者」である(SYS-034)。この Issue で要る列だけを置き、ほかの列は、使う Issue で足す。
-- 生産者の役割は、行がないときが「なし」、役割が外れた日時が空のときが「あり」、入っているときが「外れた」である。
-- 会員1人につき1件までにする(ENT-005)。役割が外れた生産者が、もう一度生産者になるときは、新しい会員のアカウントに作る(FR-206)。
create table public.producers (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null unique references public.members (id),
  -- 役割を付けたもとの招待(ENT-006)。
  invitation_id uuid not null unique references public.producer_invitations (id),
  -- 生産者向けの利用規約に同意した日時(FR-002)。
  terms_agreed_at timestamptz not null,
  -- アプリケーション手数料の率(FR-015、FR-063)。百分率の数で持つ。最初の値は15%(ADR-0005)。
  -- 小数の誤差なしで、円未満を切り捨てた額を求めるため、numeric にする。
  application_fee_percent numeric(5, 2) not null default 15.00
    constraint producers_application_fee_percent_check
      check (application_fee_percent >= 0 and application_fee_percent < 100),
  -- 生産者の Stripe のアカウントの ID(IF-009)。作るまでは空で、その間は支払いの受け付けが無効のため、注文を受け付けない。
  stripe_account_id text unique,
  -- 役割が外れた日時(TRN-041)。
  removed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.producers enable row level security;
grant select on public.producers to service_role;

-- 会員が、役割が外れていない生産者なら true を返す。「会員とログイン」が、2段階認証が要るかと、退会できるかを決めるときに呼ぶ
-- (SYS-043。管理者の表を admin_find_account を通して読むのと同じ形)。データの口からは呼べない(ほかの関数の中で使う)。
-- 生産者の表を読むため、定義した者(postgres)の権限で動かす。
create function public.producer_has_active_role(p_member_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.producers
    where member_id = p_member_id
      and removed_at is null
  );
$$;

-- メールアドレスが、生産者の行を持つ退会していない会員のものなら true を返す。
-- 生産者は会員1人につき1件までのため(ENT-005)、役割が外れた生産者の会員も含める。データの口からは呼べない。
-- auth.users を読むため、定義した者(postgres)の権限で動かす。
create function public.producer_is_producer_email(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users u
    join public.members m on m.auth_user_id = u.id and m.withdrawn_at is null
    join public.producers p on p.member_id = m.id
    where lower(u.email) = p_email
  );
$$;

-- 2段階認証が要るアカウントかを決める関数(20261201093000_admins.sql)に、役割が外れていない生産者の会員を足す(FR-147、AUTH-013)。
-- 決める場所は、この関数1つのままにする。ログインを終えたかを決める関数(account_login_is_complete)も、この関数を使う。
create or replace function public.account_requires_second_factor(p_auth_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.admin_find_account(p_auth_user_id) a
    where a.admin_id is not null
      and a.removed_at is null
  )
  or exists (
    select 1
    from public.members m
    where m.auth_user_id = p_auth_user_id
      and m.withdrawn_at is null
      and public.producer_has_active_role(m.id)
  );
$$;

-- 会員が退会できるかを返す関数(20261203120000_member_withdrawal.sql)に、役割が外れていない生産者は退会できないことを足す。
-- 生産者の退会(TRN-041)は、退会できる条件(FR-159)が、注文、返金の申し出、不審請求、メッセージの状態に依るため、
-- 機能を作る順の「入金の画面と不審請求」のあとに作る。それまでは、生産者の役割を持つ会員の退会を止める(議事録_2026_1203)。
create or replace function public.account_withdrawal_allowed(p_member_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1
    from public.members
    where id = p_member_id
      and withdrawn_at is null
  )
  and not public.producer_has_active_role(p_member_id);
$$;

-- 招待を受ける画面(SCR-032)を開いたときに、リンクの状態を返す。何も変えない(AUTH-017)。
-- status:
--   usable: 同意できる。email は招待されたメールアドレス、has_member はそのメールアドレスの退会していない会員がいるか
--           (画面で、パスワードを決める欄を出すかに使う。どちらの道かは、同意を書き込むときの状態で決め直す)。
--   expired: このリンクは使えず(期限を過ぎた、送り直しで使えなくした)、その招待に使えるリンクもない。新しいリンクを送らせられる(FR-229)。
--   superseded: このリンクは使えないが、その招待に、期限の前の使えるリンクがある。最新のメールのリンクを開くよう示す。
--   used: 招待は受けられた(FR-217)。cancelled: 招待は取り消された(FR-233)。
--   refused: 受けられない招待(管理者のメールアドレスになった(FR-243)、すでに生産者の会員のメールアドレス(ENT-005))。
--   not_found: リンクがない。
-- RETURNS TABLE ではなく型で返すのは、データベースの型で、項目が null になりうることを表すためである。
create type public.producer_invitation_link_check as (
  status text,
  email text,
  has_member boolean
);

-- 招待とリンクの状態を読む。招待を受ける画面と、同意と、新しいリンクを送らせることで、同じ順に確かめるため、1つにまとめる。
-- データの口からは呼べない(ほかの関数の中で使う)。
-- auth.users を読む関数を呼ぶため、定義した者(postgres)の権限で動かす。
create function public.producer_invitation_status(p_invitation_id uuid, p_link_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_invitation public.producer_invitations%rowtype;
  v_link public.expiring_links%rowtype;
begin
  select * into strict v_invitation from public.producer_invitations where id = p_invitation_id;
  select * into strict v_link from public.expiring_links where id = p_link_id;

  if v_invitation.cancelled_at is not null then
    return 'cancelled';
  end if;
  if v_invitation.accepted_at is not null or v_link.used_at is not null then
    return 'used';
  end if;
  if public.producer_is_admin_email(v_invitation.email)
    or public.producer_is_producer_email(v_invitation.email)
  then
    return 'refused';
  end if;
  if v_link.revoked_at is null and v_link.expires_at > now() then
    return 'usable';
  end if;
  if exists (
    select 1
    from public.expiring_links
    where producer_invitation_id = p_invitation_id
      and used_at is null
      and revoked_at is null
      and expires_at > now()
  ) then
    return 'superseded';
  end if;
  return 'expired';
end;
$$;

-- 招待を受ける画面(SCR-032)を開いたときに呼ぶ。Next.js のアプリが、管理用の鍵で呼ぶ。
-- auth.users を読むため、定義した者(postgres)の権限で動かす。
create function public.producer_check_invitation_link(p_token_hash bytea)
returns public.producer_invitation_link_check
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_link public.expiring_links%rowtype;
  v_status text;
  v_email text;
begin
  select * into v_link
  from public.expiring_links
  where token_hash = p_token_hash
    and purpose = 'producer_invitation';

  if not found then
    return row('not_found', null, null)::public.producer_invitation_link_check;
  end if;

  v_status := public.producer_invitation_status(v_link.producer_invitation_id, v_link.id);
  if v_status <> 'usable' then
    return row(v_status, null, null)::public.producer_invitation_link_check;
  end if;

  select email into strict v_email from public.producer_invitations where id = v_link.producer_invitation_id;
  return row(
    'usable',
    v_email,
    exists (
      select 1
      from auth.users u
      join public.members m on m.auth_user_id = u.id and m.withdrawn_at is null
      where lower(u.email) = v_email
    )
  )::public.producer_invitation_link_check;
end;
$$;

grant execute on function public.producer_check_invitation_link(bytea) to service_role;

-- 招待に同意する(SCR-032。TRN-034、FR-002、FR-003)。Next.js のアプリが、管理用の鍵で呼ぶ。
-- p_auth_user_id(型を作る仕組みが null を受けない型にするため、省ける形にしている):
--   省く: 会員のアカウントがある人の同意。そのメールアドレスの退会していない会員に、生産者の役割を付ける。
--   値あり: 会員のアカウントがない人の同意。Next.js のアプリが、本人が決めたパスワードで作った Supabase の認証のアカウントを渡す
--           (AUTH-019、AUTH-020)。そのアカウントで会員を作り、生産者の役割を付ける。購入者向けの利用規約とプライバシーポリシーへの
--           同意は、Next.js のアプリが確かめてから呼ぶ(FR-212)。
-- 渡されたアカウントは信じず、メールアドレスが招待のメールアドレスと同じで、会員も管理者も指していないことを確かめる。
-- 会員の登録の申し込みは、メールアドレスの持ち主でない人も送れ、その人が決めたパスワードのアカウントが残ることがあるためである。
-- (1) リンクから招待を読み、招待の行を排他で押さえてから、リンクの行を押さえる。送り直しと取り消しの関数と同じ順にし、
--     互いに待ち合わないようにするためである。同じ招待への2つの同意も、ここで順に並ぶ(TST-005)。
-- (2) 招待とリンクの状態を確かめる(FR-217、FR-218、FR-233、FR-243、ENT-005)。
-- (3) 会員の行を、退会と同じ for no key update で押さえる。生産者の行を足すときの外部キーの確かめ(for key share)は、
--     退会の押さえとぶつからないため、押さえないと、退会の書き込みと同じ時に役割が付き、退会した会員に役割が残る。
-- (4) 生産者の行を作り、招待を受けられたものにして、招待されたメールアドレスを消し(基本設計書の「残す期間と消し方」)、リンクを使う。
-- (5) その会員のログインの状態を、Supabase の認証の記録とサイトの記録の両方から消す(FR-253)。次のログインで、2段階認証を求める。
-- 返す値:
--   accepted: 生産者の役割を付けた。
--   used、cancelled、refused、expired、superseded、not_found: producer_invitation_status と同じ。役割は付けない。
--   path_changed: 画面を開いたあとに、会員のアカウントの有無が変わった(p_auth_user_id がないのに会員がいない、など)。
--   invalid_account: 渡されたアカウントが、招待のメールアドレスのものでないか、すでに会員か管理者を指している。
-- accepted 以外のとき、Next.js のアプリは、作ったアカウントをその場で消す(FR-233)。
-- auth.users と auth.sessions を読み書きするため、定義した者(postgres)の権限で動かす。
create function public.producer_accept_invitation(p_token_hash bytea, p_auth_user_id uuid default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link_id uuid;
  v_invitation_id uuid;
  v_status text;
  v_email text;
  v_auth_user_id uuid;
  v_member_id uuid;
begin
  select id, producer_invitation_id into v_link_id, v_invitation_id
  from public.expiring_links
  where token_hash = p_token_hash
    and purpose = 'producer_invitation';

  if not found then
    return 'not_found';
  end if;

  select email into v_email from public.producer_invitations where id = v_invitation_id for update;
  perform 1 from public.expiring_links where id = v_link_id for update;

  v_status := public.producer_invitation_status(v_invitation_id, v_link_id);
  if v_status <> 'usable' then
    return v_status;
  end if;

  if p_auth_user_id is null then
    select m.id, u.id into v_member_id, v_auth_user_id
    from auth.users u
    join public.members m on m.auth_user_id = u.id
    where lower(u.email) = v_email
      and m.withdrawn_at is null
    for no key update of m;

    if not found then
      return 'path_changed';
    end if;
  else
    -- アカウントの行を押さえ、会員と管理者の書き込みと順に並べる(account_check_single_account_kind と同じ押さえ方)。
    perform 1
    from auth.users
    where id = p_auth_user_id
      and lower(email) = v_email
    for no key update;

    if not found
      or exists (select 1 from public.members where auth_user_id = p_auth_user_id)
      or exists (select 1 from public.admin_find_account(p_auth_user_id) a where a.admin_id is not null)
    then
      return 'invalid_account';
    end if;

    v_auth_user_id := p_auth_user_id;
    insert into public.members (auth_user_id, terms_agreed_at)
    values (v_auth_user_id, now())
    returning id into v_member_id;
  end if;

  insert into public.producers (member_id, invitation_id, terms_agreed_at)
  values (v_member_id, v_invitation_id, now());

  update public.producer_invitations
  set accepted_at = now(),
      email = null
  where id = v_invitation_id;

  update public.expiring_links set used_at = now() where id = v_link_id;

  delete from auth.sessions where user_id = v_auth_user_id;
  delete from public.login_sessions where auth_user_id = v_auth_user_id;

  return 'accepted';
end;
$$;

grant execute on function public.producer_accept_invitation(bytea, uuid) to service_role;

-- 期限の過ぎたリンクのページから、招待されたメールアドレスに新しいリンクを送らせる(SCR-032。FR-229)。
-- Next.js のアプリが、管理用の鍵で呼ぶ。メールアドレスは入れさせず、開いたリンクの記録から招待を読む(AUTH-018)。
-- 送れるかは、開いたリンクではなく、招待の状態で決める。送るのは、招待がまだ受けられておらず、受けられない招待でもなく
-- (FR-233、FR-256)、その招待に、期限の前の使えるリンクが1つもないときだけである。古いリンクを知った人が、押すたびに本人へ
-- メールを出し、本人の新しいリンクを使えなくすることを防ぐためである。メールは、1つの招待に1時間に1通までになる。
-- 返す値: sent、superseded(使えるリンクがある)、used、cancelled、refused、not_found。usable のリンクからは送らない(usable を返す)。
-- auth.users を読む関数を呼ぶため、定義した者(postgres)の権限で動かす。
create function public.producer_reissue_invitation_link(
  p_token_hash bytea,
  p_link_id uuid,
  p_new_token_hash bytea,
  p_expires_at timestamptz,
  p_notification_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link_id uuid;
  v_invitation_id uuid;
  v_status text;
begin
  select id, producer_invitation_id into v_link_id, v_invitation_id
  from public.expiring_links
  where token_hash = p_token_hash
    and purpose = 'producer_invitation';

  if not found then
    return 'not_found';
  end if;

  perform 1 from public.producer_invitations where id = v_invitation_id for update;

  v_status := public.producer_invitation_status(v_invitation_id, v_link_id);
  if v_status <> 'expired' then
    return v_status;
  end if;

  perform public.producer_issue_invitation_link(
    v_invitation_id, p_link_id, p_new_token_hash, p_expires_at, p_notification_id
  );

  return 'sent';
end;
$$;

grant execute on function public.producer_reissue_invitation_link(bytea, uuid, bytea, timestamptz, uuid)
  to service_role;

-- 招待を送る関数(20261204030000_producer_invitations.sql)に、生産者の行を持つ会員のメールアドレスには送らない確かめを足す
-- (ENT-005。Issue #267 の「補足」)。返す値に already_producer を足す。
-- create or replace のため、実行の権限(service_role だけ)は、そのまま残る。
create or replace function public.producer_send_invitation(
  p_session_id uuid,
  p_auth_user_id uuid,
  p_email text,
  p_link_id uuid,
  p_token_hash bytea,
  p_expires_at timestamptz,
  p_notification_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id uuid;
  v_email text := lower(btrim(p_email));
  v_invitation_id uuid;
begin
  v_admin_id := public.producer_lock_signed_in_admin(p_session_id, p_auth_user_id);
  if v_admin_id is null then
    return 'rejected';
  end if;

  if public.producer_is_admin_email(v_email) then
    return 'admin_email';
  end if;

  if public.producer_is_producer_email(v_email) then
    return 'already_producer';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('producer_invitation:' || v_email, 0));

  select id into v_invitation_id
  from public.producer_invitations
  where email = v_email
    and accepted_at is null
    and cancelled_at is null
  for update;

  if not found then
    insert into public.producer_invitations (email, invited_by_admin_id)
    values (v_email, v_admin_id)
    returning id into v_invitation_id;
  end if;

  perform public.producer_issue_invitation_link(
    v_invitation_id, p_link_id, p_token_hash, p_expires_at, p_notification_id
  );

  return 'sent';
end;
$$;

-- 一覧の行から送り直す関数(20261204030000_producer_invitations.sql)にも、同じ確かめを足す。返す値に already_producer を足す。
create or replace function public.producer_resend_invitation(
  p_session_id uuid,
  p_auth_user_id uuid,
  p_invitation_id uuid,
  p_link_id uuid,
  p_token_hash bytea,
  p_expires_at timestamptz,
  p_notification_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  if public.producer_lock_signed_in_admin(p_session_id, p_auth_user_id) is null then
    return 'rejected';
  end if;

  select email into v_email
  from public.producer_invitations
  where id = p_invitation_id
    and accepted_at is null
    and cancelled_at is null
  for update;

  if not found then
    return 'not_open';
  end if;

  if public.producer_is_admin_email(v_email) then
    return 'admin_email';
  end if;

  if public.producer_is_producer_email(v_email) then
    return 'already_producer';
  end if;

  perform public.producer_issue_invitation_link(
    p_invitation_id, p_link_id, p_token_hash, p_expires_at, p_notification_id
  );

  return 'sent';
end;
$$;
