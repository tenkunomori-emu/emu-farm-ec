-- 2段階認証の手段の追加と削除(Issue #249)で使う表と関数。
-- 2つ目以降の手段の登録(FR-226)、手段の削除(FR-244)、その直前の本人の確かめ(FR-251)、
-- 消したときにほかの画面のログインの状態を終わらせること(FR-250、AUTH-031)、登録と削除の知らせ(IF-089、FR-228)を作る。
-- 作りの決定は、議事録_2026_1202 の【2段階認証の手段の追加と削除の作り(Issue #249)】にある。

-- 追加の前の確かめ直し(FR-251)の日時。確かめ直しのあと10分だけ、その画面で追加を受け付け、追加を終えたら空に戻す。
-- QR コードを読む時間が要るため、確かめ直しと追加の間に時間を置く。削除は、確かめ直しと同じ1回の操作で行い、この列を使わない。
alter table public.login_sessions
  add column reauthenticated_at timestamptz;

-- 送った知らせ(ENT-023)に、手段の削除の知らせ(IF-089。宛先は会員か管理者)を足す。
-- 登録の知らせと同じく、手段の ID を持ち、同じ手段に二重に記録しない。手段の行は消えるため、外部キーにしない。
alter table public.sent_notifications
  drop constraint sent_notifications_kind_check,
  add constraint sent_notifications_kind_check
    check (kind in (
      'registration_confirmation', 'already_registered', 'password_reset', 'member_registration_refused',
      'second_factor_enrollment', 'second_factor_registered', 'second_factor_removed'
    )),
  drop constraint sent_notifications_kind_recipient_check,
  add constraint sent_notifications_kind_recipient_check check (
    (kind in ('registration_confirmation', 'password_reset', 'second_factor_enrollment')
      and recipient_link_id is not null)
    or (kind = 'already_registered' and recipient_member_id is not null)
    or (kind = 'member_registration_refused' and recipient_admin_id is not null)
    or (kind in ('second_factor_registered', 'second_factor_removed')
      and (recipient_member_id is not null or recipient_admin_id is not null))
  ),
  drop constraint sent_notifications_second_factor_check,
  add constraint sent_notifications_second_factor_check
    check ((kind in ('second_factor_registered', 'second_factor_removed')) = (second_factor_id is not null));

create unique index sent_notifications_second_factor_removed_idx
  on public.sent_notifications (second_factor_id)
  where kind = 'second_factor_removed';

-- 知らせの宛先(会員か管理者の id)を返す。外されていない会員か管理者でないときは、両方とも空である。
-- 登録の知らせと削除の知らせの書き込みが使う。データの口からは呼べない(ほかの関数の中で使う)。
create type public.account_notification_recipient as (
  member_id uuid,
  admin_id uuid
);

create function public.account_notification_recipient(p_auth_user_id uuid)
returns public.account_notification_recipient
language sql
stable
security invoker
set search_path = ''
as $$
  select row(
    (select m.id from public.members m
     where m.auth_user_id = p_auth_user_id and m.withdrawn_at is null),
    (select a.admin_id from public.admin_find_account(p_auth_user_id) a
     where a.admin_id is not null and a.removed_at is null)
  )::public.account_notification_recipient;
$$;

-- 確認済みの手段のうち、登録の知らせ(IF-089)をまだ記録していないものに記録し、記録した知らせの id を返す(FR-228)。
-- 手段の ID で記録の有無を見るため、前の書き込みが失敗したあとでも、取りこぼさず、二重にもならない。
-- 2段階目を終える書き込み(account_complete_second_factor)と、追加を終える書き込みが使う。
-- auth.mfa_factors を読むため、定義した者(postgres)の権限で動かす。データの口からは呼べない。
create function public.account_record_registered_factor_notifications(p_auth_user_id uuid)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recipient public.account_notification_recipient;
  v_notification_ids uuid[];
begin
  v_recipient := public.account_notification_recipient(p_auth_user_id);
  if v_recipient.member_id is null and v_recipient.admin_id is null then
    return '{}';
  end if;

  with recorded as (
    insert into public.sent_notifications (id, kind, recipient_member_id, recipient_admin_id, second_factor_id)
    select gen_random_uuid(), 'second_factor_registered', v_recipient.member_id, v_recipient.admin_id, f.id
    from auth.mfa_factors f
    where f.user_id = p_auth_user_id
      and f.status::text = 'verified'
    on conflict (second_factor_id) where kind = 'second_factor_registered' do nothing
    returning id
  )
  select coalesce(array_agg(id), '{}') into v_notification_ids from recorded;

  return v_notification_ids;
end;
$$;

-- 2段階目を終える書き込み(Issue #248)の、登録の知らせを記録する部分を、上の関数に置き換える。動きは変えない。
-- create or replace のため、実行の権限(service_role だけ)は、そのまま残る。
create or replace function public.account_complete_second_factor(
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

  v_notification_ids := public.account_record_registered_factor_notifications(p_auth_user_id);

  delete from public.login_sessions
  where auth_user_id = p_auth_user_id
    and session_id <> p_session_id
    and second_factor_verified_at is null;

  return row('completed', v_notification_ids)::public.account_second_factor_completion;
end;
$$;

-- この画面が、2段階認証が要る人の、ログインを終えたログインの状態かを確かめる(追加と削除の前の確かめ)。
-- サイトの記録で2段階目を終えていて、Supabase の認証のログインの状態が aal2 のときだけ true を返す。
-- auth.sessions を共有で押さえ、同じ時にパスワードの再設定などでログインの状態が消されても、書き込みを続けないようにする。
-- データの口からは呼べない(ほかの関数の中で使う)。
create function public.account_lock_signed_in_session(p_session_id uuid, p_auth_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.account_lock_active_account(p_auth_user_id) is null
    or not public.account_requires_second_factor(p_auth_user_id)
  then
    return false;
  end if;

  perform 1
  from auth.sessions
  where id = p_session_id
    and user_id = p_auth_user_id
    and aal::text = 'aal2'
  for share;

  if not found then
    return false;
  end if;

  perform 1
  from public.login_sessions
  where session_id = p_session_id
    and auth_user_id = p_auth_user_id
    and second_factor_verified_at is not null;

  return found;
end;
$$;

-- 追加の前の確かめ直し(FR-251)を記録する。Next.js のアプリが、パスワードと今の手段のコードを確かめたあとに呼ぶ。
-- (1) この画面がログインを終えていることを確かめ、(2) 確かめ直した日時を入れ、(3) 2段階目の数を0に戻し(AUTH-028。コードが合ったため)、
-- (4) その人のほかのログインの状態の記録のうち、2段階目を終えていないものを消す(Supabase の認証も、コードが合ったときに消すため)。
-- 記録したら true を返す。
create function public.account_record_reauthentication(
  p_session_id uuid,
  p_auth_user_id uuid,
  p_email_key bytea
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.account_lock_signed_in_session(p_session_id, p_auth_user_id) then
    return false;
  end if;

  update public.login_sessions
  set reauthenticated_at = now()
  where session_id = p_session_id
    and auth_user_id = p_auth_user_id;

  update public.login_throttles
  set second_factor_failures = 0,
      last_second_factor_failure_at = null
  where email_key = p_email_key;

  delete from public.login_sessions
  where auth_user_id = p_auth_user_id
    and session_id <> p_session_id
    and second_factor_verified_at is null;

  return true;
end;
$$;

grant execute on function public.account_record_reauthentication(uuid, uuid, bytea) to service_role;

-- この画面で、確かめ直しから10分たっていないかを返す(追加の受け付け。FR-251)。
-- Next.js のアプリが、QR コードを出す前と、新しい手段のコードを Supabase の認証に送る前に呼ぶ。
create function public.account_reauthentication_valid(p_session_id uuid, p_auth_user_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1
    from public.login_sessions
    where session_id = p_session_id
      and auth_user_id = p_auth_user_id
      and second_factor_verified_at is not null
      and reauthenticated_at > now() - interval '10 minutes'
  );
$$;

grant execute on function public.account_reauthentication_valid(uuid, uuid) to service_role;

-- 追加を終える(FR-226)。Supabase の認証で、新しい手段のコードが合ったあとに呼ぶ。
-- (1) 確認済みの手段のうち、登録の知らせ(IF-089)をまだ記録していないものに記録する。手段は Supabase の認証で
--     すでに確認済みのため、この画面のログインの状態が消えていても記録する(知らせを取りこぼさないため)。
-- (2) この画面の確かめ直しを使えなくする。
-- (3) その人のほかのログインの状態の記録のうち、2段階目を終えていないものを消す(Supabase の認証も消すため)。
-- 返す値: status は completed(この画面のログインを終えたまま)か rejected(この画面のログインの状態がない)。
-- notification_ids は、(1) で記録した登録の知らせの id である。Next.js のアプリが、応答のあとにすぐ送る(IF-105)。
create function public.account_finish_second_factor_addition(p_session_id uuid, p_auth_user_id uuid)
returns public.account_second_factor_completion
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_notification_ids uuid[];
  v_signed_in boolean;
begin
  v_signed_in := public.account_lock_signed_in_session(p_session_id, p_auth_user_id);
  v_notification_ids := public.account_record_registered_factor_notifications(p_auth_user_id);

  if not v_signed_in then
    return row('rejected', v_notification_ids)::public.account_second_factor_completion;
  end if;

  update public.login_sessions
  set reauthenticated_at = null
  where session_id = p_session_id
    and auth_user_id = p_auth_user_id;

  delete from public.login_sessions
  where auth_user_id = p_auth_user_id
    and session_id <> p_session_id
    and second_factor_verified_at is null;

  return row('completed', v_notification_ids)::public.account_second_factor_completion;
end;
$$;

grant execute on function public.account_finish_second_factor_addition(uuid, uuid) to service_role;

-- 本人が手段を1つ消す(FR-244、FR-250、FR-251、AUTH-024、AUTH-031)。Next.js のアプリが、パスワードと、
-- 残す手段のコードを確かめたあとに呼ぶ。Supabase の認証の API ではなく、この関数1つで消す。
-- API で消すと、データベースとは別の書き込みになり、2つの画面が同時に別々の手段を消したときに手段が0になるためと、
-- ログインの状態を消す書き込みを同じ関数で行えない(AUTH-031)ためである。
-- 手段の行を消しても、ログインの状態の aal は下がらない(aal は mfa_amr_claims から求められ、手段の行と結び付いていない)。
-- (1) その人の手段の書き込みを、ほかの削除と順に並べる(同じ人の削除が同時に進まないようにする)。
-- (2) この画面がログインを終えていること、消す手段が確認済みで本人のものであること、確認済みの手段が2つ以上あること、
--     この画面のログインの状態が最後に確かめた手段(auth.sessions.factor_id)が、本人の確認済みの手段で、消す手段ではないことを確かめる。
--     最後の条件は、残す手段のコードで確かめたこと(残る手段を本人が今持っていること)を、データベースでも確かめるためである。
-- (3) 手段の行を消す(その手段の challenge は、外部キーで消える)。
-- (4) この画面を除く、その人のログインの状態を、Supabase の認証の記録とサイトの記録の両方から消す
--     (リフレッシュトークンと amr_claims は、外部キーで消える)。
-- (5) 2段階目の数を0に戻す(AUTH-028。コードが合ったため)。
-- (6) 削除の知らせ(IF-089)を記録する。
-- 返す値: status は removed(消した)、rejected(この画面のログインを終えていない)、not_found(消す手段がない)、
-- last_factor(確認済みの手段が1つだけ)、not_verified_with_remaining(この画面が最後に確かめた手段が、残す手段でない)。
-- notification_ids は、removed のときに記録した削除の知らせの id である。
-- auth.sessions と auth.mfa_factors を書き換えるため、定義した者(postgres)の権限で動かす。
create function public.account_remove_second_factor(
  p_session_id uuid,
  p_auth_user_id uuid,
  p_factor_id uuid,
  p_email_key bytea
)
returns public.account_second_factor_completion
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recipient public.account_notification_recipient;
  v_session_factor_id uuid;
  v_notification_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('account_second_factor:' || p_auth_user_id::text, 0));

  if not public.account_lock_signed_in_session(p_session_id, p_auth_user_id) then
    return row('rejected', '{}')::public.account_second_factor_completion;
  end if;

  perform 1
  from auth.mfa_factors
  where id = p_factor_id
    and user_id = p_auth_user_id
    and status::text = 'verified';

  if not found then
    return row('not_found', '{}')::public.account_second_factor_completion;
  end if;

  if public.account_verified_factor_count(p_auth_user_id) < 2 then
    return row('last_factor', '{}')::public.account_second_factor_completion;
  end if;

  select factor_id into v_session_factor_id
  from auth.sessions
  where id = p_session_id;

  if v_session_factor_id is null
    or v_session_factor_id = p_factor_id
    or not exists (
      select 1 from auth.mfa_factors
      where id = v_session_factor_id
        and user_id = p_auth_user_id
        and status::text = 'verified'
    )
  then
    return row('not_verified_with_remaining', '{}')::public.account_second_factor_completion;
  end if;

  delete from auth.mfa_factors
  where id = p_factor_id;

  delete from auth.sessions
  where user_id = p_auth_user_id
    and id <> p_session_id;

  delete from public.login_sessions
  where auth_user_id = p_auth_user_id
    and session_id <> p_session_id;

  update public.login_throttles
  set second_factor_failures = 0,
      last_second_factor_failure_at = null
  where email_key = p_email_key;

  v_recipient := public.account_notification_recipient(p_auth_user_id);
  v_notification_id := gen_random_uuid();
  insert into public.sent_notifications (id, kind, recipient_member_id, recipient_admin_id, second_factor_id)
  values (v_notification_id, 'second_factor_removed', v_recipient.member_id, v_recipient.admin_id, p_factor_id);

  return row('removed', array[v_notification_id])::public.account_second_factor_completion;
end;
$$;

grant execute on function public.account_remove_second_factor(uuid, uuid, uuid, bytea) to service_role;
