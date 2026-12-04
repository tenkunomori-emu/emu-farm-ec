-- 生産者の招待(Issue #267)で使う表と関数。
-- 管理者が、生産者の一覧(SCR-047)から招待を送り(FR-001、IF-090)、送り直し(FR-219)、まだ受けられていない招待を取り消す(FR-231)。
-- 招待を受ける画面(SCR-032)と、リンクを使う関数は、「招待への同意と、生産者の役割」の Issue で作る。
-- 作りの決定は、Issue #267 の「補足」にある。

-- 生産者の招待(ENT-006)。データを持つのは「生産者」である(SYS-034)。
-- 招待は、受けられるか取り消されるまで残す(FR-230)。招待されたメールアドレスは、受けられたときと取り消されたときに消す
-- (基本設計書の「残す期間と消し方」)。行は残し、招待のリンクの記録が、どの招待のものかを指せるようにする(AUTH-018)。
-- 招待した管理者は、メールアドレスではなく、管理者(ENT-025)の1件を指す(AUTH-036)。
create table public.producer_invitations (
  id uuid primary key default gen_random_uuid(),
  -- 小文字にそろえ、前後の空白を除いた値を持つ(Supabase の認証と同じ比べ方)。
  email text
    constraint producer_invitations_email_check check (email = lower(btrim(email)) and email like '_%@_%'),
  invited_by_admin_id uuid not null references public.admins (id),
  created_at timestamptz not null default now(),
  -- 受けられた日時。「招待への同意と、生産者の役割」の Issue で入れる。
  accepted_at timestamptz,
  -- 取り消された日時(FR-231)。
  cancelled_at timestamptz,
  constraint producer_invitations_closed_check check (num_nonnulls(accepted_at, cancelled_at) <= 1),
  -- メールアドレスは、まだ受けられていない招待だけが持つ。
  constraint producer_invitations_email_kept_check
    check ((email is not null) = (accepted_at is null and cancelled_at is null))
);

-- まだ受けられていない招待は、1つのメールアドレスに1つだけにする。同じメールアドレスに送り直すときは、
-- 招待の行を新しく作らず、その招待に新しいリンクを出す(FR-219、FR-249)。
create unique index producer_invitations_one_open_idx
  on public.producer_invitations (email)
  where accepted_at is null and cancelled_at is null;

alter table public.producer_invitations enable row level security;
grant select, insert, update on public.producer_invitations to service_role;

-- 期限のあるリンク(ENT-003)に、用途「生産者の招待」(FR-001)を足す。指す先は、招待である。
-- まだアカウントのない人にも送るため、Supabase の認証のアカウントは指さない。
-- 招待のリンクの記録は、招待が残っている間、期限を過ぎても、使えなくしても残す(AUTH-018)。
-- 役目を終えたリンクを消す処理(cleanup.ts の deleteFinishedLinks)は、用途を挙げて選ぶため、招待のリンクは消さない。
alter table public.expiring_links
  add column producer_invitation_id uuid references public.producer_invitations (id) on delete cascade,
  drop constraint expiring_links_purpose_check,
  add constraint expiring_links_purpose_check
    check (purpose in (
      'registration_confirmation', 'password_reset', 'second_factor_enrollment', 'producer_invitation'
    )),
  drop constraint expiring_links_target_check,
  add constraint expiring_links_target_check check (
    (purpose = 'producer_invitation' and producer_invitation_id is not null and auth_user_id is null)
    or (purpose <> 'producer_invitation' and auth_user_id is not null and producer_invitation_id is null)
  );

-- 使える状態のリンクは、1つの招待に1つだけにする(AUTH-018、FR-219、FR-249)。
-- アカウントを指すリンクの決まり(expiring_links_one_usable_idx)は、招待のリンクには効かないため、別に置く。
create unique index expiring_links_one_usable_invitation_idx
  on public.expiring_links (producer_invitation_id)
  where producer_invitation_id is not null and used_at is null and revoked_at is null;

-- 送った知らせ(ENT-023)に、生産者の招待(IF-090)を足す。
-- 宛先は、リンクの記録である(リンクを入れるメールの決まり。IF-057)。メールアドレスは、送るときに、リンクが指す招待から読む。
-- 送り直しで、同じリンクのメールを作り直せるようにするためである(IF-105)。
alter table public.sent_notifications
  drop constraint sent_notifications_kind_check,
  add constraint sent_notifications_kind_check
    check (kind in (
      'registration_confirmation', 'already_registered', 'password_reset', 'member_registration_refused',
      'second_factor_enrollment', 'second_factor_registered', 'second_factor_removed', 'producer_invitation'
    )),
  drop constraint sent_notifications_kind_recipient_check,
  add constraint sent_notifications_kind_recipient_check check (
    (kind in ('registration_confirmation', 'password_reset', 'second_factor_enrollment', 'producer_invitation')
      and recipient_link_id is not null)
    or (kind = 'already_registered' and recipient_member_id is not null)
    or (kind = 'member_registration_refused' and recipient_admin_id is not null)
    or (kind in ('second_factor_registered', 'second_factor_removed')
      and (recipient_member_id is not null or recipient_admin_id is not null))
  );

-- この画面が、ログインを終えた(2段階目を終えた)、外されていない管理者のログインの状態なら、その管理者の id を返す。
-- 違うときは、null を返す。アカウントの行と、ログインの状態を共有で押さえる(account_lock_signed_in_session)。
-- 招待を送る、取り消す関数の最初で使う(SYS-018)。データの口からは呼べない(ほかの関数の中で使う)。
create function public.producer_lock_signed_in_admin(p_session_id uuid, p_auth_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.account_lock_signed_in_session(p_session_id, p_auth_user_id) then
    return null;
  end if;

  return (
    select a.admin_id
    from public.admin_find_account(p_auth_user_id) a
    where a.removed_at is null
  );
end;
$$;

-- メールアドレスが、外されていない管理者のアカウントのものなら true を返す(FR-004、FR-243)。
-- 外したスタッフのメールアドレスは、管理者のアカウントとして扱わない(FR-205)。データの口からは呼べない(ほかの関数の中で使う)。
-- auth.users を読むため、定義した者(postgres)の権限で動かす。
create function public.producer_is_admin_email(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users u
    cross join lateral public.admin_find_account(u.id) a
    where lower(u.email) = p_email
      and a.admin_id is not null
      and a.removed_at is null
  );
$$;

-- 招待に新しいリンクを出す。その招待の使える状態のリンクを使えなくし(FR-219、FR-249)、新しいリンクと、その知らせ(IF-090)を、
-- 同じ書き込みで作る(SYS-022、IF-105)。呼ぶ側が、招待の行を排他で押さえてから呼ぶ。データの口からは呼べない。
create function public.producer_issue_invitation_link(
  p_invitation_id uuid,
  p_link_id uuid,
  p_token_hash bytea,
  p_expires_at timestamptz,
  p_notification_id uuid
)
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.expiring_links
  set revoked_at = now()
  where producer_invitation_id = p_invitation_id
    and used_at is null
    and revoked_at is null;

  insert into public.expiring_links (id, purpose, producer_invitation_id, token_hash, expires_at)
  values (p_link_id, 'producer_invitation', p_invitation_id, p_token_hash, p_expires_at);

  insert into public.sent_notifications (id, kind, recipient_link_id)
  values (p_notification_id, 'producer_invitation', p_link_id);
$$;

-- 生産者の招待を、メールアドレスを指定して送る(SCR-047 の入力欄。FR-001、FR-004、FR-219)。Next.js のアプリが、管理用の鍵で呼ぶ。
-- リンクの値は、サーバーだけが持つ秘密の値から作るため(AUTH-015)、Next.js のアプリが、リンクの id と、値から求めた値を渡す。
-- authenticated に付けないのは、ログイン中のトークンで直接呼ばれると、自分で決めた値のリンクを作れるためである。
-- (1) この画面が、ログインを終えた管理者のログインの状態であることを確かめる。
-- (2) 管理者のアカウントのメールアドレスには送らない(FR-004)。
-- (3) 同じメールアドレスの書き込みを、メールアドレスごとのロックで順に並べる。
-- (4) まだ受けられていない招待があれば、その招待を使い、なければ作る。
-- (5) その招待に新しいリンクを出す(producer_issue_invitation_link)。
-- 返す値: sent(送る知らせを記録した)、admin_email(管理者のメールアドレス)、rejected(この画面がログインを終えた管理者でない)。
-- 管理者を確かめる関数を呼ぶため、定義した者(postgres)の権限で動かす。
create function public.producer_send_invitation(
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

grant execute on function public.producer_send_invitation(uuid, uuid, text, uuid, bytea, timestamptz, uuid)
  to service_role;

-- 一覧の行から、その招待を送り直す(SCR-047。FR-219)。Next.js のアプリが、管理用の鍵で呼ぶ。
-- 招待の id で送り直し、まだ受けられていない招待のときだけ、新しいリンクを出す。メールアドレスで送り直すと、
-- 一覧を開いたあとにほかの画面で取り消された招待が、新しい招待として作り直されるためである(FR-231)。
-- 招待を送ったあとに、そのメールアドレスで管理者のアカウントが作られたとき(FR-243)は、送らない。
-- 返す値: sent、not_open(受けられた、取り消された、ない)、admin_email、rejected(この画面がログインを終えた管理者でない)。
-- 管理者を確かめる関数を呼ぶため、定義した者(postgres)の権限で動かす。
create function public.producer_resend_invitation(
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

  perform public.producer_issue_invitation_link(
    p_invitation_id, p_link_id, p_token_hash, p_expires_at, p_notification_id
  );

  return 'sent';
end;
$$;

grant execute on function public.producer_resend_invitation(uuid, uuid, uuid, uuid, bytea, timestamptz, uuid)
  to service_role;

-- まだ受けられていない生産者の招待を取り消す(FR-231)。Next.js のアプリが、管理用の鍵で呼ぶ。
-- 取り消した日時を入れ、招待されたメールアドレスを消し(基本設計書の「残す期間と消し方」)、その招待の使える状態のリンクを使えなくする。
-- まだ送っていない知らせは、リンクが使えなくなるため、送らない(IF-106)。
-- 返す値: cancelled(取り消した)、not_open(受けられた、取り消された、ない)、rejected(この画面がログインを終えた管理者でない)。
-- 管理者を確かめる関数を呼ぶため、定義した者(postgres)の権限で動かす。
create function public.producer_cancel_invitation(
  p_session_id uuid,
  p_auth_user_id uuid,
  p_invitation_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.producer_lock_signed_in_admin(p_session_id, p_auth_user_id) is null then
    return 'rejected';
  end if;

  perform 1
  from public.producer_invitations
  where id = p_invitation_id
    and accepted_at is null
    and cancelled_at is null
  for update;

  if not found then
    return 'not_open';
  end if;

  update public.producer_invitations
  set cancelled_at = now(),
      email = null
  where id = p_invitation_id;

  update public.expiring_links
  set revoked_at = now()
  where producer_invitation_id = p_invitation_id
    and used_at is null
    and revoked_at is null;

  return 'cancelled';
end;
$$;

grant execute on function public.producer_cancel_invitation(uuid, uuid, uuid) to service_role;

-- まだ受けられていない生産者の招待を、最後に送った順(新しい順)に返す(SCR-047。FR-230)。
-- 管理者だけが読める(「読み書きできる範囲」の「管理の記録」)。Next.js のアプリが、その人のログインの状態で呼ぶ(AUTH-040)。
-- ログインを終えた管理者でないときは、行を返さない。
-- 招待とリンクの表を読むため、定義した者(postgres)の権限で動かす。
create function public.producer_list_open_invitations()
returns table (
  invitation_id uuid,
  email text,
  invited_at timestamptz,
  last_sent_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, i.email, i.created_at, max(l.created_at)
  from public.producer_invitations i
  join public.expiring_links l on l.producer_invitation_id = i.id
  where i.accepted_at is null
    and i.cancelled_at is null
    and public.account_current_admin_id() is not null
  group by i.id
  order by max(l.created_at) desc, i.id;
$$;

grant execute on function public.producer_list_open_invitations() to authenticated;
