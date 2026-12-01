-- パスワードの再設定と、ログインの制限(Issue #233)で使う表と関数。
-- 再設定のリンク(ENT-003 の用途「パスワードの再設定」)と、その知らせ(IF-087)を足し、
-- ログインの制限の記録(ENT-031)を作る(基本設計書の AUTH-016〜AUTH-018、AUTH-026、AUTH-027、AUTH-031)。
-- どの表と関数も、ログインしている人がいない処理(ログイン、メールのリンクの処理、期限で動く処理)だけが、
-- 管理用の鍵(service_role)で使う(AUTH-041)。anon と authenticated には、権限を付けない。

-- 期限のあるリンク(ENT-003)に、用途「パスワードの再設定」を足す。指す先は、会員の Supabase の認証のアカウントである。
-- 使える状態のリンクを、同じアカウントで1つだけにする決まり(expiring_links_one_usable_idx)は、この用途にも効く。
alter table public.expiring_links
  drop constraint expiring_links_purpose_check,
  add constraint expiring_links_purpose_check
    check (purpose in ('registration_confirmation', 'password_reset')),
  drop constraint expiring_links_target_check,
  add constraint expiring_links_target_check
    check (purpose not in ('registration_confirmation', 'password_reset') or auth_user_id is not null);

-- 送った知らせ(ENT-023)に、パスワードの再設定(IF-087)を足す。宛先は、再設定のリンクである。
alter table public.sent_notifications
  drop constraint sent_notifications_kind_check,
  add constraint sent_notifications_kind_check
    check (kind in ('registration_confirmation', 'already_registered', 'password_reset')),
  drop constraint sent_notifications_kind_recipient_check,
  add constraint sent_notifications_kind_recipient_check check (
    (kind in ('registration_confirmation', 'password_reset') and recipient_link_id is not null)
    or (kind = 'already_registered' and recipient_member_id is not null)
  );

-- ログインの制限の記録(ENT-031)。入れられたメールアドレスごとに、パスワードの間違いを数える(AUTH-026)。
-- アカウントがあるかどうかに関わらず数える(登録されているかが、他人に分からないようにするため)。
-- メールアドレスは持たず、Next.js のアプリが、サーバーだけが持つ秘密の値で求めた、元に戻せない値を持つ。
-- 2段階目のコードの間違い(AUTH-028)の項目は、2段階認証の Issue で足す。
create table public.login_throttles (
  email_key bytea primary key,
  password_failures integer not null default 0
    constraint login_throttles_password_failures_check check (password_failures >= 0),
  last_password_failure_at timestamptz,
  -- 再設定のあとの印(AUTH-027)から求めた、元に戻せない値と、印を出した日時。ブラウザは、印そのものを持つ。
  reset_marker_hash bytea,
  reset_marker_issued_at timestamptz,
  constraint login_throttles_marker_check
    check (num_nonnulls(reset_marker_hash, reset_marker_issued_at) in (0, 2))
);

alter table public.login_throttles enable row level security;
grant select, insert, update, delete on public.login_throttles to service_role;

-- ログインを受け付けるかを決める(AUTH-026、AUTH-027)。パスワードを確かめる前に呼ぶ。
-- 受け付けないのは、10回続けて間違え、最後の間違いから30分たっていないときである。
-- ただし、再設定を終えたブラウザの印が合い、出してから1時間たっていなければ、受け付ける。印のないブラウザは、p_marker_hash を省く。
create function public.account_login_allowed(p_email_key bytea, p_marker_hash bytea default null)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select not exists (
    select 1
    from public.login_throttles t
    where t.email_key = p_email_key
      and t.password_failures >= 10
      and t.last_password_failure_at > now() - interval '30 minutes'
      and not (
        p_marker_hash is not null
        and t.reset_marker_hash = p_marker_hash
        and t.reset_marker_issued_at > now() - interval '1 hour'
      )
  );
$$;

grant execute on function public.account_login_allowed(bytea, bytea) to service_role;

-- パスワードの間違いを1回数える(AUTH-026)。最後の間違いから30分たっていれば、数を0に戻してから数える。
-- 同時に届いた間違いも、取りこぼさずに数える(行を押さえて足す)。
create function public.account_record_login_failure(p_email_key bytea)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.login_throttles (email_key, password_failures, last_password_failure_at)
  values (p_email_key, 1, now())
  on conflict (email_key) do update
  set password_failures = case
        when public.login_throttles.last_password_failure_at <= now() - interval '30 minutes'
          or public.login_throttles.last_password_failure_at is null
        then 1
        else public.login_throttles.password_failures + 1
      end,
      last_password_failure_at = now();
$$;

grant execute on function public.account_record_login_failure(bytea) to service_role;

-- ログインに成功したら、数を0に戻し、再設定のあとの印を使えなくする(AUTH-026、AUTH-027)。
create function public.account_record_login_success(p_email_key bytea)
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.login_throttles
  set password_failures = 0,
      last_password_failure_at = null,
      reset_marker_hash = null,
      reset_marker_issued_at = null
  where email_key = p_email_key;
$$;

grant execute on function public.account_record_login_success(bytea) to service_role;

-- パスワードの再設定の申し込みを記録する(FR-149)。前の再設定のリンクを使えなくし(AUTH-018)、
-- 新しいリンクと、再設定の知らせ(IF-087)を、同じ書き込みで作る(SYS-022、IF-105)。
-- 会員を指していて、退会していないアカウントのときだけ記録し、true を返す。
-- 会員の行を共有で押さえ、同じ時に退会の書き込みが進んでも、退会した会員のリンクが残らないようにする。
create function public.account_record_password_reset(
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
  perform 1
  from public.members
  where auth_user_id = p_auth_user_id
    and withdrawn_at is null
  for share;

  if not found then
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

grant execute on function public.account_record_password_reset(uuid, uuid, bytea, timestamptz, uuid)
  to service_role;

-- 再設定のリンクを確かめる(SCR-027 を開いたとき)。リンクを使ったことにはしない(AUTH-017)。
-- 返す値: usable、used(使った、または使えなくした)、expired、not_found。
-- 期限は、確かめるときに、期限そのもので決める(AUTH-016)。
create function public.account_check_password_reset_link(p_token_hash bytea)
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
        when not exists (
          select 1 from public.members m
          where m.auth_user_id = l.auth_user_id and m.withdrawn_at is null
        ) then 'not_found'
        else 'usable'
      end
      from public.expiring_links l
      where l.token_hash = p_token_hash
        and l.purpose = 'password_reset'
    ),
    'not_found'
  );
$$;

grant execute on function public.account_check_password_reset_link(bytea) to service_role;

-- 再設定のリンクを使う(新しいパスワードが決められたとき。AUTH-017、AUTH-018)。
-- リンクを使ったことにし、その人のログインの状態を、サイトの記録と Supabase の認証の両方で、すべて終わらせる
-- (FR-246、AUTH-031。同じ書き込みで行う。SYS-045)。パスワードは、このあと Next.js のアプリが変える(AUTH-020)。
-- リンクを先に使ったことにするのは、同じリンクで、パスワードが2回変えられないようにするためである(FR-150)。
-- 返す status: claimed、used、expired、not_found。claimed のときだけ、アカウントとメールアドレスを返す。
-- Supabase の認証のログインの状態(auth.sessions)を消すため、定義した者(postgres)の権限で動かす。
create type public.account_password_reset_claim as (
  status text,
  auth_user_id uuid,
  email text
);

create function public.account_claim_password_reset(p_token_hash bytea)
returns public.account_password_reset_claim
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.expiring_links%rowtype;
  v_email text;
begin
  select * into v_link
  from public.expiring_links
  where token_hash = p_token_hash
    and purpose = 'password_reset'
  for update;

  if not found then
    return row('not_found', null, null)::public.account_password_reset_claim;
  end if;
  if v_link.used_at is not null or v_link.revoked_at is not null then
    return row('used', null, null)::public.account_password_reset_claim;
  end if;
  if v_link.expires_at <= now() then
    return row('expired', null, null)::public.account_password_reset_claim;
  end if;

  perform 1
  from public.members
  where auth_user_id = v_link.auth_user_id
    and withdrawn_at is null
  for share;

  if not found then
    return row('not_found', null, null)::public.account_password_reset_claim;
  end if;

  select u.email into strict v_email from auth.users u where u.id = v_link.auth_user_id;

  update public.expiring_links set used_at = now() where id = v_link.id;
  delete from auth.sessions where user_id = v_link.auth_user_id;
  delete from public.login_sessions where auth_user_id = v_link.auth_user_id;

  return row('claimed', v_link.auth_user_id, v_email)::public.account_password_reset_claim;
end;
$$;

grant execute on function public.account_claim_password_reset(bytea) to service_role;

-- 再設定を終えたら、その人のログインの状態を、もう一度すべて終わらせ(FR-246、AUTH-031)、
-- 数を0に戻し、再設定を終えたブラウザの印を記録する(AUTH-027)。パスワードを変えたあとに呼ぶ。
-- リンクを使ったあと、パスワードを変えるまでの間は、前のパスワードが使える。その間に、前のパスワードでログインされたときも、
-- そのログインの状態を残さないためである。
-- 消す順番は、auth.sessions を先にする。ログインの記録(account_record_login)が auth.sessions の行を押さえているときは、
-- その記録が確定するのを待ってから消すため、そのあとの login_sessions の削除が、確定した記録も消す
-- (READ COMMITTED では、文ごとに、その時点で確定した行を見る)。
-- Supabase の認証のログインの状態(auth.sessions)を消すため、定義した者(postgres)の権限で動かす。
create function public.account_finish_password_reset(
  p_auth_user_id uuid,
  p_email_key bytea,
  p_marker_hash bytea
)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from auth.sessions where user_id = p_auth_user_id;
  delete from public.login_sessions where auth_user_id = p_auth_user_id;

  insert into public.login_throttles (email_key, reset_marker_hash, reset_marker_issued_at)
  values (p_email_key, p_marker_hash, now())
  on conflict (email_key) do update
  set password_failures = 0,
      last_password_failure_at = null,
      reset_marker_hash = excluded.reset_marker_hash,
      reset_marker_issued_at = excluded.reset_marker_issued_at;
$$;

grant execute on function public.account_finish_password_reset(uuid, bytea, bytea) to service_role;

-- 役目を終えたログインの制限の記録を消す(AUTH-026、OPS-039)。消した数を返す。
-- 消すのは、数が0(最後の間違いから30分たったものを含む)で、使える印のない記録である。
create function public.account_delete_idle_login_throttles(p_limit integer)
returns integer
language sql
security invoker
set search_path = ''
as $$
  with idle as (
    select email_key
    from public.login_throttles
    where (password_failures = 0 or last_password_failure_at <= now() - interval '30 minutes')
      and (reset_marker_issued_at is null or reset_marker_issued_at <= now() - interval '1 hour')
    limit p_limit
  ),
  deleted as (
    delete from public.login_throttles t
    using idle
    where t.email_key = idle.email_key
    returning 1
  )
  select count(*)::integer from deleted;
$$;

grant execute on function public.account_delete_idle_login_throttles(integer) to service_role;

-- ログインの状態を記録する関数(20261130114600_login_sessions.sql)に、Supabase の認証のログインの状態が
-- まだあることの確かめを足す(FR-246、AUTH-031)。
-- 前のパスワードでのログインが、本人の再設定と重なり、account_finish_password_reset が消したあとに記録されると、
-- その記録が残るためである。auth.sessions の行を共有で押さえるため、account_finish_password_reset の auth.sessions の削除は、
-- 記録の前か後かのどちらかに決まる。記録の前なら、この関数は rejected を返す。後なら、続く login_sessions の削除が、
-- 確定した記録も消す(account_finish_password_reset は、auth.sessions を先に消す)。
-- auth.sessions を読むため、定義した者(postgres)の権限で動かす。create or replace のため、実行の権限はそのまま残る。
create or replace function public.account_record_login(p_session_id uuid, p_auth_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1
  from public.members
  where auth_user_id = p_auth_user_id
    and withdrawn_at is null
  for share;

  if not found then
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
