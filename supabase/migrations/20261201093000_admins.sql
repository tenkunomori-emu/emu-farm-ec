-- 管理者の入口と、最初のオーナー(Issue #234)で使う表と関数。
-- 管理者(ENT-025)を作り、管理者のログイン(FR-146)、最初のオーナー(FR-167)、管理者のメールアドレスでの
-- 会員の登録の申し込み(FR-143)、管理者のパスワードの再設定(FR-149)で使う関数を足す。
-- 管理者のログインは、2段階目を終えるまで、ログインの途中(AUTH-023)である。2段階目は、2段階認証の Issue で作る。
-- それまでは、管理者として受け付けるログインの状態はなく、管理者の行も読めない(AUTH-013、AUTH-030)。

-- 管理者(ENT-025)。メールアドレスとパスワードは、Supabase の認証が持つ(SYS-014)。データを持つのは「管理者の機能」である(SYS-041)。
-- 外したスタッフの行は残し、Supabase の認証のアカウントを消すと、アカウントを指さなくなる(AUTH-035)。
-- 外したスタッフに写すメールアドレス(AUTH-035)の項目は、スタッフを外す Issue で足す。
create table public.admins (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users (id) on delete set null,
  role text not null
    constraint admins_role_check check (role in ('owner', 'staff')),
  -- スタッフを外した日時(FR-173)。オーナーは外せない(オーナーを外すときは、先に引き継ぐ。FR-175)。
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  -- Supabase の認証のアカウントを指していない管理者は、外したスタッフだけである。
  constraint admins_auth_user_check check (auth_user_id is not null or removed_at is not null),
  constraint admins_owner_not_removed_check check (role = 'staff' or removed_at is null)
);

-- オーナーは、つねに1人だけである(FR-167、FR-175)。
create unique index admins_one_owner_idx on public.admins ((true)) where role = 'owner';

alter table public.admins enable row level security;
grant select, insert on public.admins to service_role;

-- 1つの Supabase の認証のアカウントを、会員と管理者の両方が指さないようにする(AUTH-011)。
-- 同じアカウントへの会員と管理者の書き込みが同時に進んでも、両方が通らないように、アカウントの行を押さえてから確かめる。
-- auth.users を押さえ、ほかのモジュールの表を読むため、定義した者(postgres)の権限で動かす。
create function public.account_check_single_account_kind()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.auth_user_id is null then
    return new;
  end if;

  perform 1 from auth.users where id = new.auth_user_id for no key update;

  if tg_table_name = 'members' then
    if exists (select 1 from public.admins where auth_user_id = new.auth_user_id) then
      raise exception 'account % already belongs to an admin', new.auth_user_id
        using errcode = 'check_violation';
    end if;
  elsif exists (select 1 from public.members where auth_user_id = new.auth_user_id) then
    raise exception 'account % already belongs to a member', new.auth_user_id
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger members_single_account_kind
  before insert or update of auth_user_id on public.members
  for each row execute function public.account_check_single_account_kind();

create trigger admins_single_account_kind
  before insert or update of auth_user_id on public.admins
  for each row execute function public.account_check_single_account_kind();

-- 「管理者の機能」が用意する読み取り(SYS-043)。そのアカウントを指している管理者を返す。ないときは、null を返す。
-- 外したスタッフ(removed_at が入っている)も返す。管理者のアカウントとして扱うかは、呼ぶ側が removed_at で決める(FR-205)。
create type public.admin_account as (
  admin_id uuid,
  role text,
  removed_at timestamptz
);

create function public.admin_find_account(p_auth_user_id uuid)
returns public.admin_account
language sql
stable
security invoker
set search_path = ''
as $$
  select row(a.id, a.role, a.removed_at)::public.admin_account
  from public.admins a
  where a.auth_user_id = p_auth_user_id;
$$;

grant execute on function public.admin_find_account(uuid) to service_role;

-- 「管理者の機能」が用意する読み取り(SYS-043)。外されていない管理者の行を共有で押さえ、あれば true を返す。
-- 同じ時にスタッフを外す書き込みが進んでも、外した管理者のログインの状態やリンクが残らないようにするため。
-- 行を押さえるには、表を変える権限が要るため、定義した者(postgres)の権限で動かす。
create function public.admin_lock_active_account(p_auth_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1
  from public.admins
  where auth_user_id = p_auth_user_id
    and removed_at is null
  for share;

  return found;
end;
$$;

grant execute on function public.admin_lock_active_account(uuid) to service_role;

-- 最初のオーナーを作る(FR-167)。オーナーがいないときだけ作り、created を返す。いるときは、owner_exists を返す。
-- Supabase の認証のアカウントは、呼ぶ前に、最初のオーナーを作るスクリプトが作る。
-- 同時に2つ作られても、オーナーを1人にする決まり(admins_one_owner_idx)が、あとのほうを止める。
create function public.admin_create_first_owner(p_auth_user_id uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_constraint text;
begin
  if exists (select 1 from public.admins where role = 'owner') then
    return 'owner_exists';
  end if;

  insert into public.admins (auth_user_id, role) values (p_auth_user_id, 'owner');
  return 'created';
exception
  when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'admins_one_owner_idx' then
      return 'owner_exists';
    end if;
    raise;
end;
$$;

grant execute on function public.admin_create_first_owner(uuid) to service_role;

-- 2段階認証が要るアカウントかを決める(FR-147、AUTH-013)。決める場所は、この関数1つにする。
-- 今は、外されていない管理者だけである。生産者の役割を持つ会員は、生産者の登録の Issue で、この関数に足す。
-- ほかのモジュールの表を読むため、定義した者(postgres)の権限で動かす。
create function public.account_requires_second_factor(p_auth_user_id uuid)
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
  );
$$;

-- 管理者の入口で、パスワードを確かめたあとに、ログインの状態を記録する(AUTH-029)。2段階目は、まだ終えていない(AUTH-023)。
-- 記録するのは、外されていない管理者を指しているアカウントだけである(AUTH-011、AUTH-012)。会員のアカウントには、記録せず、rejected を返す。
-- Supabase の認証のログインの状態がまだあることも確かめる(account_record_login と同じ理由。FR-246)。
-- 返す値: recorded(記録した)、rejected(記録しない)。
-- auth.sessions を読むため、定義した者(postgres)の権限で動かす。
create function public.account_record_admin_login(p_session_id uuid, p_auth_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.admin_lock_active_account(p_auth_user_id) then
    return 'rejected';
  end if;

  perform 1
  from auth.sessions
  where id = p_session_id
    and user_id = p_auth_user_id
  for share;

  if not found then
    return 'rejected';
  end if;

  insert into public.login_sessions (session_id, auth_user_id)
  values (p_session_id, p_auth_user_id);

  return 'recorded';
end;
$$;

grant execute on function public.account_record_admin_login(uuid, uuid) to service_role;

-- 求めのたびの確かめ(AUTH-030)。ログインしている管理者の id を返す。受け付けないときは、null を返す。
-- 受け付けるのは、アクセストークンの session_id が記録にあり、そのアカウントがアクセストークンの人と同じで、
-- 2段階目を終えていて、管理者が外されていないときだけである。ログインの途中(AUTH-023)は、受け付けない。
-- Next.js のアプリが、その人のログインの状態で呼び(AUTH-040)、行ごとの決まりも、この関数で確かめる。
-- ログインの状態の表を読むため、定義した者(postgres)の権限で動かす。
create function public.account_current_admin_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select a.admin_id
  from public.login_sessions s
  cross join lateral public.admin_find_account(s.auth_user_id) a
  where s.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
    and s.auth_user_id = auth.uid()
    and s.second_factor_verified_at is not null
    and a.admin_id is not null
    and a.removed_at is null;
$$;

grant execute on function public.account_current_admin_id() to authenticated;

-- 管理者のログインの状態を返す。管理者の画面(SCR-046)と、2段階認証の確認(SCR-025)の行き先を決めるために使う。
-- 返す値: signed_in(2段階目を終えた)、second_factor_required(ログインの途中で、パスワードを確かめてから1時間たっていない)、
-- null(管理者のログインの状態ではない。1時間を過ぎたログインの途中を含む。AUTH-023)。
-- ログインの状態の表を読むため、定義した者(postgres)の権限で動かす。
create function public.account_current_admin_login_status()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when s.second_factor_verified_at is not null then 'signed_in'
    when s.created_at > now() - interval '1 hour' then 'second_factor_required'
  end
  from public.login_sessions s
  cross join lateral public.admin_find_account(s.auth_user_id) a
  where s.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
    and s.auth_user_id = auth.uid()
    and a.admin_id is not null
    and a.removed_at is null;
$$;

grant execute on function public.account_current_admin_login_status() to authenticated;

-- 管理者(ENT-025)は、管理者だけが読める(「読み書きできる範囲」の「管理の記録」)。2段階目を終えるまでは、読めない。
-- 管理者が変えられる項目は、まだない。スタッフの招待と外すこと、オーナーの引き継ぎの Issue で、権限と決まりを足す。
grant select on public.admins to authenticated;

create policy admins_select_admin on public.admins
  for select
  to authenticated
  using ((select public.account_current_admin_id()) is not null);

-- 期限を過ぎたログインの途中を消す(AUTH-023、AUTH-031)。消した数を返す。期限で動く処理(1時間ごと)が呼ぶ。
-- 対象は、2段階認証が要る人の、2段階目を終えずに、パスワードを確かめてから1時間を過ぎたログインの状態である。
-- 2段階認証が要らない会員のログインの状態は、2段階目の日時が空のままのため、対象にしない。
-- Supabase の認証のログインの状態も、同じ書き込みで終わらせる。
-- Supabase の認証のログインの状態(auth.sessions)を消すため、定義した者(postgres)の権限で動かす。
create function public.account_delete_expired_pending_logins(p_limit integer)
returns integer
language sql
security definer
set search_path = ''
as $$
  with expired as (
    select session_id
    from public.login_sessions
    where second_factor_verified_at is null
      and created_at <= now() - interval '1 hour'
      and public.account_requires_second_factor(auth_user_id)
    order by created_at
    limit p_limit
  ),
  deleted_auth as (
    delete from auth.sessions s
    using expired e
    where s.id = e.session_id
  ),
  deleted as (
    delete from public.login_sessions l
    using expired e
    where l.session_id = e.session_id
    returning 1
  )
  select count(*)::integer from deleted;
$$;

grant execute on function public.account_delete_expired_pending_logins(integer) to service_role;

-- 外されていない会員か管理者を指しているアカウントの種類を返す。member、admin、null(どちらでもない)。
-- パスワードの再設定のリンクを確かめるときに使う(FR-149)。
create function public.account_active_account_kind(p_auth_user_id uuid)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when exists (
      select 1 from public.members m
      where m.auth_user_id = p_auth_user_id and m.withdrawn_at is null
    ) then 'member'
    when exists (
      select 1 from public.admin_find_account(p_auth_user_id) a
      where a.admin_id is not null and a.removed_at is null
    ) then 'admin'
  end;
$$;

grant execute on function public.account_active_account_kind(uuid) to service_role;

-- 外されていない会員か管理者の行を共有で押さえ、その種類を返す。member、admin、null(どちらでもない)。
-- 同じ時に退会やスタッフを外す書き込みが進んでも、その人のリンクが残らないようにするため(account_record_password_reset と同じ理由)。
create function public.account_lock_active_account(p_auth_user_id uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform 1
  from public.members
  where auth_user_id = p_auth_user_id
    and withdrawn_at is null
  for share;

  if found then
    return 'member';
  end if;

  if public.admin_lock_active_account(p_auth_user_id) then
    return 'admin';
  end if;

  return null;
end;
$$;

grant execute on function public.account_lock_active_account(uuid) to service_role;

-- 申し込まれたメールアドレスを分ける関数(20261128124000_member_registration.sql)に、管理者を分ける条件を足す(FR-143、SYS-043)。
-- 返す kind に、admin(外されていない管理者)を足す。外したスタッフのアカウントが、消される前に残っているときは、
-- withdrawing(退会の書き込みのあと、アカウントを消す前の会員)と同じに扱い、アカウントを作らず、メールも送らない(AUTH-035、AUTH-038)。
-- admin のときは、会員に登録できない知らせ(IF-085)の宛先として、管理者の id を返す。
alter type public.account_registration_target add attribute admin_id uuid;

create or replace function public.account_find_registration_target(p_email text)
returns public.account_registration_target
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_target public.account_registration_target;
begin
  select
    case
      when u.id is null then 'new'
      when a.admin_id is not null and a.removed_at is null then 'admin'
      when a.admin_id is not null then 'withdrawing'
      when m.id is null then 'pending'
      when m.withdrawn_at is null then 'member'
      else 'withdrawing'
    end,
    u.id,
    case when m.withdrawn_at is null then m.id end,
    case when a.removed_at is null then a.admin_id end
  into strict v_target
  from (select lower(btrim(p_email)) as email) e
  left join auth.users u on lower(u.email) = e.email
  left join public.members m on m.auth_user_id = u.id
  left join lateral public.admin_find_account(u.id) a on true;

  return v_target;
end;
$$;

-- 消す申し込みを選ぶ関数(20261128124000_member_registration.sql)に、管理者を指しているアカウントを除く条件を足す
-- (AUTH-019 の「会員も管理者も指していないアカウント」、SYS-043)。外したスタッフのアカウントも除く。
-- 外したスタッフのアカウントを消すやり直しは、AUTH-038 の処理が行う。
create or replace function public.account_list_expired_applications(p_limit integer)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.id
  from auth.users u
  where u.created_at <= now() - interval '1 hour'
    and not exists (select 1 from public.members m where m.auth_user_id = u.id)
    and not exists (
      select 1 from public.admin_find_account(u.id) a where a.admin_id is not null
    )
  order by u.created_at
  limit p_limit;
$$;

-- 送った知らせ(ENT-023)に、会員に登録できない知らせ(IF-085)を足す。宛先は、管理者である(IF-057)。
alter table public.sent_notifications
  add column recipient_admin_id uuid references public.admins (id),
  drop constraint sent_notifications_kind_check,
  add constraint sent_notifications_kind_check
    check (kind in (
      'registration_confirmation', 'already_registered', 'password_reset', 'member_registration_refused'
    )),
  drop constraint sent_notifications_recipient_check,
  add constraint sent_notifications_recipient_check
    check (num_nonnulls(recipient_member_id, recipient_link_id, recipient_admin_id) = 1),
  drop constraint sent_notifications_kind_recipient_check,
  add constraint sent_notifications_kind_recipient_check check (
    (kind in ('registration_confirmation', 'password_reset') and recipient_link_id is not null)
    or (kind = 'already_registered' and recipient_member_id is not null)
    or (kind = 'member_registration_refused' and recipient_admin_id is not null)
  );

-- 会員に登録できない知らせ(IF-085)を、送る前のものとして記録する(IF-105)。
-- 送った知らせ(ENT-023)は「知らせ」のデータのため、「知らせ」の関数として置き、「会員とログイン」が呼ぶ(SYS-043)。
create function public.notification_record_member_registration_refused(
  p_notification_id uuid,
  p_admin_id uuid
)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.sent_notifications (id, kind, recipient_admin_id)
  values (p_notification_id, 'member_registration_refused', p_admin_id);
$$;

grant execute on function public.notification_record_member_registration_refused(uuid, uuid)
  to service_role;

-- パスワードの再設定の関数(20261201060000_password_reset.sql)を、管理者にも使えるようにする(FR-149)。
-- 会員だけを確かめていた条件を、外されていない会員か管理者に変える。create or replace のため、実行の権限はそのまま残る。

-- 申し込みを記録する。外されていない会員か管理者を指していて、行を押さえられたときだけ記録し、true を返す。
create or replace function public.account_record_password_reset(
  p_auth_user_id uuid,
  p_link_id uuid,
  p_token_hash bytea,
  p_expires_at timestamptz,
  p_notification_id uuid
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if public.account_lock_active_account(p_auth_user_id) is null then
    return false;
  end if;

  update public.expiring_links
  set revoked_at = now()
  where purpose = 'password_reset'
    and auth_user_id = p_auth_user_id
    and used_at is null
    and revoked_at is null;

  insert into public.expiring_links (id, purpose, auth_user_id, token_hash, expires_at)
  values (p_link_id, 'password_reset', p_auth_user_id, p_token_hash, p_expires_at);

  insert into public.sent_notifications (id, kind, recipient_link_id)
  values (p_notification_id, 'password_reset', p_link_id);

  return true;
end;
$$;

-- 再設定のリンクを確かめる(SCR-027 を開いたとき)。退会した会員と、外したスタッフのリンクは、not_found を返す。
create or replace function public.account_check_password_reset_link(p_token_hash bytea)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    (
      select case
        when l.used_at is not null or l.revoked_at is not null then 'used'
        when l.expires_at <= now() then 'expired'
        when public.account_active_account_kind(l.auth_user_id) is null then 'not_found'
        else 'usable'
      end
      from public.expiring_links l
      where l.token_hash = p_token_hash
        and l.purpose = 'password_reset'
    ),
    'not_found'
  );
$$;

-- 再設定のリンクを使う。claimed のときは、アカウントの種類(member か admin)も返す。
-- 再設定を終えたページのリンクを、会員にはログイン(会員の入口)、管理者には管理者のログインに向けるためである(SCR-026)。
alter type public.account_password_reset_claim add attribute account_kind text;

create or replace function public.account_claim_password_reset(p_token_hash bytea)
returns public.account_password_reset_claim
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.expiring_links%rowtype;
  v_kind text;
  v_email text;
begin
  select * into v_link
  from public.expiring_links
  where token_hash = p_token_hash
    and purpose = 'password_reset'
  for update;

  if not found then
    return row('not_found', null, null, null)::public.account_password_reset_claim;
  end if;
  if v_link.used_at is not null or v_link.revoked_at is not null then
    return row('used', null, null, null)::public.account_password_reset_claim;
  end if;
  if v_link.expires_at <= now() then
    return row('expired', null, null, null)::public.account_password_reset_claim;
  end if;

  v_kind := public.account_lock_active_account(v_link.auth_user_id);
  if v_kind is null then
    return row('not_found', null, null, null)::public.account_password_reset_claim;
  end if;

  select u.email into strict v_email from auth.users u where u.id = v_link.auth_user_id;

  update public.expiring_links set used_at = now() where id = v_link.id;
  delete from auth.sessions where user_id = v_link.auth_user_id;
  delete from public.login_sessions where auth_user_id = v_link.auth_user_id;

  return row('claimed', v_link.auth_user_id, v_email, v_kind)::public.account_password_reset_claim;
end;
$$;

-- ログインの制限の記録を、パスワードが合い、入口に合うアカウントのとき(ログインの状態を記録したとき)に更新する
-- (AUTH-026、AUTH-027)。パスワードの間違いの数は、この時点で0に戻す(2段階目のコードの間違いは、AUTH-028 で別に数える)。
-- 再設定のあとの印は、ログインを終えたときに使えなくする。2段階認証が要る人(account_requires_second_factor)は、
-- パスワードが合っただけではログインを終えていない(AUTH-023)ため、印を残し、2段階目を終えたときに使えなくする
-- (2段階認証の Issue で作る)。印は、出してから1時間で使えなくなるため、残しても長くは効かない。
-- 返す値: 印を使えなくしたら true、残したら false。入口は、true のときだけ、印の Cookie を消す。
-- 2段階認証が要るかを読むため、定義した者(postgres)の権限で動かす。
drop function public.account_record_login_success(bytea);

create function public.account_record_login_success(p_email_key bytea, p_auth_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_keep_marker boolean := public.account_requires_second_factor(p_auth_user_id);
begin
  update public.login_throttles
  set password_failures = 0,
      last_password_failure_at = null,
      reset_marker_hash = case when v_keep_marker then reset_marker_hash end,
      reset_marker_issued_at = case when v_keep_marker then reset_marker_issued_at end
  where email_key = p_email_key;
  return not v_keep_marker;
end;
$$;

grant execute on function public.account_record_login_success(bytea, uuid) to service_role;
