-- 2段階認証(Issue #248)で使う表と関数。
-- ログインの2段階目(SCR-025)と、手段を1つも登録していない人の最初の登録(SCR-028)を作る
-- (基本設計書の AUTH-013、AUTH-018、AUTH-022〜AUTH-030)。手段そのものは、Supabase の認証が持つ(SYS-014)。
-- 作りの決定は、議事録_2026_1202 の【2段階認証の作り(Issue #248)】にある。

-- 期限のあるリンク(ENT-003)に、用途「2段階認証の手段の登録」(FR-247)を足す。指す先は、Supabase の認証のアカウントである。
-- 使える状態のリンクを、同じアカウントで1つだけにする決まり(expiring_links_one_usable_idx)は、この用途にも効く(FR-249)。
alter table public.expiring_links
  drop constraint expiring_links_purpose_check,
  add constraint expiring_links_purpose_check
    check (purpose in ('registration_confirmation', 'password_reset', 'second_factor_enrollment')),
  drop constraint expiring_links_target_check,
  add constraint expiring_links_target_check
    check (auth_user_id is not null);

-- 送った知らせ(ENT-023)に、手段を登録するためのリンク(IF-088。宛先はリンク)と、
-- 手段の登録の知らせ(IF-089。宛先は会員か管理者)を足す。
-- IF-089 は、登録された手段の ID を持ち、同じ手段に二重に記録しない。手段は Supabase の認証の記録のため、
-- 外部キーにしない(手段が消されても、送った知らせは残す)。
alter table public.sent_notifications
  add column second_factor_id uuid,
  drop constraint sent_notifications_kind_check,
  add constraint sent_notifications_kind_check
    check (kind in (
      'registration_confirmation', 'already_registered', 'password_reset', 'member_registration_refused',
      'second_factor_enrollment', 'second_factor_registered'
    )),
  drop constraint sent_notifications_kind_recipient_check,
  add constraint sent_notifications_kind_recipient_check check (
    (kind in ('registration_confirmation', 'password_reset', 'second_factor_enrollment')
      and recipient_link_id is not null)
    or (kind = 'already_registered' and recipient_member_id is not null)
    or (kind = 'member_registration_refused' and recipient_admin_id is not null)
    or (kind = 'second_factor_registered'
      and (recipient_member_id is not null or recipient_admin_id is not null))
  ),
  add constraint sent_notifications_second_factor_check
    check ((kind = 'second_factor_registered') = (second_factor_id is not null));

create unique index sent_notifications_second_factor_registered_idx
  on public.sent_notifications (second_factor_id)
  where kind = 'second_factor_registered';

-- ログインの制限の記録(ENT-031)に、2段階目のコードの間違い(AUTH-028)を足す。
-- 鍵は、パスワードの間違いと同じく、アカウントのメールアドレスから求めた値である。
alter table public.login_throttles
  add column second_factor_failures integer not null default 0
    constraint login_throttles_second_factor_failures_check check (second_factor_failures >= 0),
  add column last_second_factor_failure_at timestamptz;

-- ログインを終えたかを決める(AUTH-013、AUTH-029、AUTH-030)。決める場所は、この関数1つにする。
-- 2段階認証が要らない人は、ログインの状態が記録にあれば終えている。要る人は、2段階目を終えた日時があり、
-- アクセストークンが aal2 のときだけ終えている。account_current_login_status、account_current_member_id、
-- account_current_admin_id が使う。同じ条件を別々に書くと、画面とデータの確かめが食い違うためである。
-- 求めのたびの確かめの関数から呼ぶため、アクセストークン(auth.jwt())を読む。
create function public.account_login_is_complete(
  p_auth_user_id uuid,
  p_second_factor_verified_at timestamptz
)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select not public.account_requires_second_factor(p_auth_user_id)
    or (
      p_second_factor_verified_at is not null
      and auth.jwt() ->> 'aal' = 'aal2'
    );
$$;

-- 求めのたびの確かめ(AUTH-030)。2段階認証が要る会員は、2段階目を終えたログインの状態だけを受け付ける。
-- 今は、2段階認証が要る会員はいない(生産者の登録の Issue で、account_requires_second_factor に足す)。
create or replace function public.account_current_member_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.id
  from public.login_sessions s
  join public.members m on m.auth_user_id = s.auth_user_id
  where s.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
    and s.auth_user_id = auth.uid()
    and m.withdrawn_at is null
    and public.account_login_is_complete(s.auth_user_id, s.second_factor_verified_at);
$$;

create or replace function public.account_current_admin_id()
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
    and a.admin_id is not null
    and a.removed_at is null
    and public.account_login_is_complete(s.auth_user_id, s.second_factor_verified_at);
$$;

-- この画面のログインの状態と、アカウントの種類を返す。管理者だけを見ていた account_current_admin_login_status を置き換える。
-- 2段階認証の確認(SCR-025)と手段の画面(SCR-028)は、会員と管理者が同じページを使うため、だれのログインの途中かと、
-- 終えたあとの移り先を、この関数で決める。
-- status: signed_in(ログインを終えた)、second_factor_required(ログインの途中で、パスワードを確かめてから1時間たっていない。AUTH-023)。
-- account_kind: member か admin。
-- どちらでもない(ログインしていない、1時間を過ぎたログインの途中、退会した会員、外したスタッフ)ときは、行を返さない。
-- ログインの状態の表を読むため、定義した者(postgres)の権限で動かす。
drop function public.account_current_admin_login_status();

create type public.account_login_status as (
  status text,
  account_kind text
);

create function public.account_current_login_status()
returns public.account_login_status
language sql
stable
security definer
set search_path = ''
as $$
  select row(
    case
      when public.account_login_is_complete(s.auth_user_id, s.second_factor_verified_at) then 'signed_in'
      when s.second_factor_verified_at is null
        and s.created_at > now() - interval '1 hour' then 'second_factor_required'
    end,
    k.kind
  )::public.account_login_status
  from public.login_sessions s
  cross join lateral (select public.account_active_account_kind(s.auth_user_id) as kind) k
  where s.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
    and s.auth_user_id = auth.uid()
    and k.kind is not null
    and (
      public.account_login_is_complete(s.auth_user_id, s.second_factor_verified_at)
      or (s.second_factor_verified_at is null and s.created_at > now() - interval '1 hour')
    );
$$;

grant execute on function public.account_current_login_status() to authenticated;

-- 確認済みの2段階認証の手段の数を返す(FR-236)。未確認の手段は数えない。
-- Supabase の認証の手段の表(auth.mfa_factors)を読むため、定義した者(postgres)の権限で動かす。
create function public.account_verified_factor_count(p_auth_user_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from auth.mfa_factors
  where user_id = p_auth_user_id
    and status::text = 'verified';
$$;

grant execute on function public.account_verified_factor_count(uuid) to service_role;

-- 手段を登録するためのリンクを記録する(FR-248、FR-249)。前のリンクを使えなくし(AUTH-018)、
-- 新しいリンクと、その知らせ(IF-088)を、同じ書き込みで作る(SYS-022、IF-105)。
-- 記録するのは、外されていない会員か管理者で、2段階認証が要り、確認済みの手段がなく、
-- そのログインの状態がログインの途中(1時間以内)のときだけである。記録したら true を返す。
-- アカウントの行を共有で押さえ、同じ時に退会やスタッフを外す書き込みが進んでも、リンクが残らないようにする。
create function public.account_record_second_factor_link(
  p_session_id uuid,
  p_auth_user_id uuid,
  p_link_id uuid,
  p_token_hash bytea,
  p_expires_at timestamptz,
  p_notification_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.account_lock_active_account(p_auth_user_id) is null
    or not public.account_requires_second_factor(p_auth_user_id)
    or public.account_verified_factor_count(p_auth_user_id) > 0
  then
    return false;
  end if;

  perform 1
  from public.login_sessions
  where session_id = p_session_id
    and auth_user_id = p_auth_user_id
    and second_factor_verified_at is null
    and created_at > now() - interval '1 hour';

  if not found then
    return false;
  end if;

  update public.expiring_links
  set revoked_at = now()
  where purpose = 'second_factor_enrollment'
    and auth_user_id = p_auth_user_id
    and used_at is null
    and revoked_at is null;

  insert into public.expiring_links (id, purpose, auth_user_id, token_hash, expires_at)
  values (p_link_id, 'second_factor_enrollment', p_auth_user_id, p_token_hash, p_expires_at);

  insert into public.sent_notifications (id, kind, recipient_link_id)
  values (p_notification_id, 'second_factor_enrollment', p_link_id);

  return true;
end;
$$;

grant execute on function public.account_record_second_factor_link(uuid, uuid, uuid, bytea, timestamptz, uuid)
  to service_role;

-- 手段を登録するためのリンクを確かめる(SCR-028 を開いたときと、登録の操作のたび。FR-247)。
-- status: usable、expired、used(使った、使えなくした、すでに確認済みの手段がある)、not_found(ない、指すアカウントが
-- 外されていない会員か管理者でない、2段階認証が要らない)。usable のときだけ、指すアカウントを返す。
-- リンクを開いただけでは、何も変えない(AUTH-017)。
create type public.account_second_factor_link as (
  status text,
  auth_user_id uuid
);

create function public.account_check_second_factor_link(p_token_hash bytea)
returns public.account_second_factor_link
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select case
        when public.account_active_account_kind(l.auth_user_id) is null
          or not public.account_requires_second_factor(l.auth_user_id)
          then row('not_found', null)::public.account_second_factor_link
        when l.used_at is not null or l.revoked_at is not null
          or public.account_verified_factor_count(l.auth_user_id) > 0
          then row('used', null)::public.account_second_factor_link
        when l.expires_at <= now()
          then row('expired', null)::public.account_second_factor_link
        else row('usable', l.auth_user_id)::public.account_second_factor_link
      end
      from public.expiring_links l
      where l.token_hash = p_token_hash
        and l.purpose = 'second_factor_enrollment'
    ),
    row('not_found', null)::public.account_second_factor_link
  );
$$;

grant execute on function public.account_check_second_factor_link(bytea) to service_role;

-- 2段階目の確認と登録を受け付けるかを決める(AUTH-025、AUTH-028)。
-- 受け付けないのは、10回続けて間違え、最後の間違いから30分たっていないときである。
-- 再設定のあとの印では通さない(印が通すのは、パスワードの制限だけである。AUTH-027)。
create function public.account_second_factor_allowed(p_email_key bytea)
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
      and t.second_factor_failures >= 10
      and t.last_second_factor_failure_at > now() - interval '30 minutes'
  );
$$;

grant execute on function public.account_second_factor_allowed(bytea) to service_role;

-- 2段階目のコードの間違いを1回数える(AUTH-028)。最後の間違いから30分たっていれば、数を0に戻してから数える。
-- 記録がない(パスワードを一度も間違えていない)ときも、記録を作って数える。
create function public.account_record_second_factor_failure(p_email_key bytea)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.login_throttles (email_key, second_factor_failures, last_second_factor_failure_at)
  values (p_email_key, 1, now())
  on conflict (email_key) do update
  set second_factor_failures = case
        when public.login_throttles.last_second_factor_failure_at <= now() - interval '30 minutes'
          or public.login_throttles.last_second_factor_failure_at is null
        then 1
        else public.login_throttles.second_factor_failures + 1
      end,
      last_second_factor_failure_at = now();
$$;

grant execute on function public.account_record_second_factor_failure(bytea) to service_role;

-- 2段階目を終える(AUTH-029)。Supabase の認証でコードが合ったあとに、1つの書き込みで次を行う。
-- (1) 外されていない会員か管理者で、2段階認証が要り、Supabase の認証のログインの状態が aal2 で、
--     ログインの途中(1時間以内)であることを確かめる。
-- (2) 2段階目を終えた日時を入れる。
-- (3) 2段階目の数を0に戻し、再設定のあとの印を使えなくする(AUTH-027、AUTH-028)。
-- (4) 手段の登録のリンクを渡されたときは、使える状態なら、使ったことにする(FR-247)。
-- (5) 確認済みの手段のうち、登録の知らせ(IF-089)をまだ記録していないものに記録する(FR-228)。
--     手段の ID で記録の有無を見るため、前の書き込みが失敗したあとでも、取りこぼさず、二重にもならない。
-- (6) その人のほかのログインの状態の記録のうち、2段階目を終えていないものを消す。Supabase の認証も、
--     コードが合ったときに、aal2 でないログインの状態を消すためである。2段階目を終えたほかの端末の記録は残す(AUTH-033)。
-- 返す値: status は completed(終えた。すでに終えていたときも)か rejected(終えない)。
-- notification_ids は、(5) で記録した登録の知らせの id である。Next.js のアプリが、応答のあとにすぐ送る(IF-105)。
-- auth.sessions と auth.mfa_factors を読むため、定義した者(postgres)の権限で動かす。
create type public.account_second_factor_completion as (
  status text,
  notification_ids uuid[]
);

create function public.account_complete_second_factor(
  p_session_id uuid,
  p_auth_user_id uuid,
  p_email_key bytea,
  p_link_token_hash bytea default null
)
returns public.account_second_factor_completion
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_member_id uuid;
  v_admin_id uuid;
  v_notification_ids uuid[];
begin
  v_kind := public.account_lock_active_account(p_auth_user_id);
  if v_kind is null or not public.account_requires_second_factor(p_auth_user_id) then
    return row('rejected', '{}')::public.account_second_factor_completion;
  end if;

  perform 1
  from auth.sessions
  where id = p_session_id
    and user_id = p_auth_user_id
    and aal::text = 'aal2'
  for share;

  if not found then
    return row('rejected', '{}')::public.account_second_factor_completion;
  end if;

  if exists (
    select 1 from public.login_sessions
    where session_id = p_session_id
      and auth_user_id = p_auth_user_id
      and second_factor_verified_at is not null
  ) then
    return row('completed', '{}')::public.account_second_factor_completion;
  end if;

  update public.login_sessions
  set second_factor_verified_at = now()
  where session_id = p_session_id
    and auth_user_id = p_auth_user_id
    and second_factor_verified_at is null
    and created_at > now() - interval '1 hour';

  if not found then
    return row('rejected', '{}')::public.account_second_factor_completion;
  end if;

  update public.login_throttles
  set second_factor_failures = 0,
      last_second_factor_failure_at = null,
      reset_marker_hash = null,
      reset_marker_issued_at = null
  where email_key = p_email_key;

  if p_link_token_hash is not null then
    update public.expiring_links
    set used_at = now()
    where token_hash = p_link_token_hash
      and purpose = 'second_factor_enrollment'
      and auth_user_id = p_auth_user_id
      and used_at is null
      and revoked_at is null
      and expires_at > now();
  end if;

  if v_kind = 'member' then
    select id into v_member_id
    from public.members
    where auth_user_id = p_auth_user_id and withdrawn_at is null;
  else
    select a.admin_id into v_admin_id
    from public.admin_find_account(p_auth_user_id) a;
  end if;

  with recorded as (
    insert into public.sent_notifications (id, kind, recipient_member_id, recipient_admin_id, second_factor_id)
    select gen_random_uuid(), 'second_factor_registered', v_member_id, v_admin_id, f.id
    from auth.mfa_factors f
    where f.user_id = p_auth_user_id
      and f.status::text = 'verified'
    on conflict (second_factor_id) where kind = 'second_factor_registered' do nothing
    returning id
  )
  select coalesce(array_agg(id), '{}') into v_notification_ids from recorded;

  delete from public.login_sessions
  where auth_user_id = p_auth_user_id
    and session_id <> p_session_id
    and second_factor_verified_at is null;

  return row('completed', v_notification_ids)::public.account_second_factor_completion;
end;
$$;

grant execute on function public.account_complete_second_factor(uuid, uuid, bytea, bytea) to service_role;

-- パスワードの再設定を終えたときに、2段階目の数も0に戻す(AUTH-028)。
-- create or replace のため、実行の権限(service_role だけ)は、そのまま残る。
create or replace function public.account_finish_password_reset(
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
      second_factor_failures = 0,
      last_second_factor_failure_at = null,
      reset_marker_hash = excluded.reset_marker_hash,
      reset_marker_issued_at = excluded.reset_marker_issued_at;
$$;

-- 役目を終えたログインの制限の記録を消す(AUTH-026、AUTH-028、OPS-039)。
-- 2段階目の数を数えている途中の記録は、消さない。パスワードが合った時点で、パスワードの数は0に戻るため(AUTH-026)、
-- パスワードの条件だけで選ぶと、2段階目の間違いを数えている記録が消え、10回の制限が効かなくなるためである。
-- create or replace のため、実行の権限(service_role だけ)は、そのまま残る。
create or replace function public.account_delete_idle_login_throttles(p_limit integer)
returns integer
language sql
security invoker
set search_path = ''
as $$
  with idle as (
    select email_key
    from public.login_throttles
    where (password_failures = 0 or last_password_failure_at <= now() - interval '30 minutes')
      and (second_factor_failures = 0 or last_second_factor_failure_at <= now() - interval '30 minutes')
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
