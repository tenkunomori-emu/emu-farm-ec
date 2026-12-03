-- 会員の退会(Issue #265)で使う関数。
-- 作りの決定は、Issue #265 の「補足」にある。
-- 退会の書き込みは、データベースの関数1つで行い、そのあと Next.js のアプリが、Supabase の認証のアカウントを消す(AUTH-034)。
-- 消せなかったアカウントは、1時間ごとの処理が消し直す(AUTH-038、OPS-039)。

-- 会員が退会できるかを返す。生産者の役割を持たない会員は、いつでも退会できる(FR-157)。
-- 生産者の Issue で、生産者の役割を持つ会員の条件(FR-159)を、ここに足す。
-- データの口からは呼べない(退会の書き込みの関数の中で使う)。
create function public.account_withdrawal_allowed(p_member_id uuid)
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
  );
$$;

-- 退会の書き込み(SCR-031。FR-157、FR-161、NFR-008、AUTH-031、AUTH-034)。
-- Next.js のアプリが、パスワードを入れ直してもらって本人を確かめた(AUTH-045)あとに、管理用の鍵で呼ぶ。
-- authenticated に付けないのは、ログイン中のトークンで直接呼ばれると、パスワードの入れ直しを飛ばせるためである。
-- (1) 会員の行を排他で押さえる。同じ時のログインの記録とリンクの記録(会員の行を共有で押さえる)と、順に並べるため。
--     for update ではなく for no key update にするのは、送り先の保存の外部キーの確かめ(for key share)と、
--     ぶつからないようにするためである。ぶつかると、(3) の会員ごとのロックを持つ保存と、互いに待ち合う。
-- (2) この画面が、ログインを終えたログインの状態であることを、データベースでも確かめる(SYS-018)。
-- (3) 退会できるかを確かめる(account_withdrawal_allowed)。
-- (4) 送り先の住所と同じ会員ごとのロックを取ってから、保存した送り先を消す(NFR-008)。
--     送り先の保存は会員の行を押さえないため、ロックを取らないと、同じ時に保存した送り先が残る。
-- (5) 退会した日時を入れる。
-- (6) パスワードの再設定のリンクと、2段階認証の手段の登録のリンクを使えなくし、再設定のあとの印を消す(AUTH-034)。
-- (7) その会員のログインの状態を、Supabase の認証の記録とサイトの記録の両方から消す(AUTH-031。リフレッシュトークンは、
--     外部キーで消える)。
-- 返す値: withdrawn(退会した)、not_allowed(退会できない)、rejected(この画面がログインを終えていない、退会した会員)。
-- auth.sessions を読み書きするため、定義した者(postgres)の権限で動かす。
create function public.account_withdraw_member(
  p_session_id uuid,
  p_auth_user_id uuid,
  p_email_key bytea
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member_id uuid;
begin
  select id into v_member_id
  from public.members
  where auth_user_id = p_auth_user_id
    and withdrawn_at is null
  for no key update;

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

  perform 1
  from public.login_sessions s
  join auth.sessions a on a.id = s.session_id
  where s.session_id = p_session_id
    and s.auth_user_id = p_auth_user_id
    and (
      not public.account_requires_second_factor(p_auth_user_id)
      or (s.second_factor_verified_at is not null and a.aal::text = 'aal2')
    );

  if not found then
    return 'rejected';
  end if;

  if not public.account_withdrawal_allowed(v_member_id) then
    return 'not_allowed';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('member_addresses:' || v_member_id::text, 0));
  delete from public.member_addresses
  where member_id = v_member_id;

  update public.members
  set withdrawn_at = now()
  where id = v_member_id;

  update public.expiring_links
  set revoked_at = now()
  where auth_user_id = p_auth_user_id
    and purpose in ('password_reset', 'second_factor_enrollment')
    and used_at is null
    and revoked_at is null;

  update public.login_throttles
  set reset_marker_hash = null,
      reset_marker_issued_at = null
  where email_key = p_email_key;

  delete from auth.sessions
  where user_id = p_auth_user_id;

  delete from public.login_sessions
  where auth_user_id = p_auth_user_id;

  return 'withdrawn';
end;
$$;

grant execute on function public.account_withdraw_member(uuid, uuid, bytea) to service_role;

-- 退会したのに、Supabase の認証のアカウントがまだ残っている会員のアカウントを選ぶ(AUTH-038、OPS-039)。
-- 消すのは、Next.js のアプリが、Supabase の認証の管理用の操作で行う。消すと、会員の行の auth_user_id は、
-- 外部キーで空になり、ここで選ばれなくなる。
create function public.account_list_withdrawn_accounts(p_limit integer)
returns setof uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select auth_user_id
  from public.members
  where withdrawn_at is not null
    and auth_user_id is not null
  order by withdrawn_at
  limit p_limit;
$$;

grant execute on function public.account_list_withdrawn_accounts(integer) to service_role;
