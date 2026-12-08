-- 管理者が、生産者の2段階認証の手段の登録をすべて消す(Issue #321)で使う表と関数。
-- 手段をすべてなくした生産者がサイトに戻れるようにする操作で(FR-234)、乗っ取りへの対応にも使う。
-- 消したときは、その人のログインの状態をすべて終わらせ(FR-245、AUTH-031)、本人に知らせ(FR-228、IF-089)、
-- 操作した管理者と日時を記録する(FR-254)。作りの決定は、Issue #321 の「補足」と、基本設計書の AUTH-024 にある。

-- 2段階認証の手段を消した記録(ENT-004)。データを持つのは「会員とログイン」である(SYS-033、SYS-048)。
-- 消された人は、会員か管理者のどちらか1つを指す(基本設計書の「図に線を引いていないつながり」)。
-- 管理者を指すのは、オーナーがスタッフの手段の登録を消す操作(FR-235)で、スタッフの管理の Issue で使う。
-- 操作した管理者は、メールアドレスではなく、管理者(ENT-025)の1件を指す(AUTH-036)。
-- 書き込みは、手段の登録をすべて消す関数だけが行う。
create table public.second_factor_removals (
  id uuid primary key default gen_random_uuid(),
  removed_member_id uuid references public.members (id),
  removed_admin_id uuid references public.admins (id),
  removed_by_admin_id uuid not null references public.admins (id),
  removed_at timestamptz not null default now(),
  constraint second_factor_removals_removed_check
    check (num_nonnulls(removed_member_id, removed_admin_id) = 1)
);

create index second_factor_removals_member_idx
  on public.second_factor_removals (removed_member_id, removed_at desc);

alter table public.second_factor_removals enable row level security;
grant select on public.second_factor_removals to service_role;

-- 送った知らせ(ENT-023)に、管理者が手段の登録をすべて消した知らせ(IF-089)を足す。宛先は、会員か管理者である。
-- 本人が1つ消した知らせ(second_factor_removed)は、手段1つにつき1件で、文面も「1つ削除されました」のため、種類を分ける。
-- もとになった出来事として、消した記録(ENT-004)の1件を指す。1つの記録に、知らせは1件だけにする(1回の操作で送るのは1通)。
alter table public.sent_notifications
  add column second_factor_removal_id uuid
    constraint sent_notifications_second_factor_removal_id_key unique
    references public.second_factor_removals (id),
  drop constraint sent_notifications_kind_check,
  add constraint sent_notifications_kind_check
    check (kind in (
      'registration_confirmation', 'already_registered', 'password_reset', 'member_registration_refused',
      'second_factor_enrollment', 'second_factor_registered', 'second_factor_removed', 'producer_invitation',
      'producer_stripe_requirements', 'second_factor_all_removed'
    )),
  drop constraint sent_notifications_kind_recipient_check,
  add constraint sent_notifications_kind_recipient_check check (
    (kind in ('registration_confirmation', 'password_reset', 'second_factor_enrollment', 'producer_invitation')
      and recipient_link_id is not null)
    or (kind = 'already_registered' and recipient_member_id is not null)
    or (kind = 'member_registration_refused' and recipient_admin_id is not null)
    or (kind in ('second_factor_registered', 'second_factor_removed', 'second_factor_all_removed')
      and (recipient_member_id is not null or recipient_admin_id is not null))
    or (kind = 'producer_stripe_requirements' and recipient_producer_id is not null)
  ),
  add constraint sent_notifications_second_factor_removal_check
    check ((kind = 'second_factor_all_removed') = (second_factor_removal_id is not null));

-- 「生産者」が用意する読み取り(SYS-043)。役割が外れていない生産者の行を共有で押さえ、その会員の id を返す。
-- 記録にない生産者と、役割が外れた生産者では、null を返す。「会員とログイン」が、手段の登録をすべて消す相手を決めるときに呼ぶ。
-- 行を押さえるのは、同じ時に役割を外す書き込みが進んでも、役割のない会員の手段を消さないためである。
-- 行を押さえるには、表を変える権限が要るため、定義した者(postgres)の権限で動かす。データの口からは呼べない(ほかの関数の中で使う)。
create function public.producer_lock_active_member(p_producer_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member_id uuid;
begin
  select member_id into v_member_id
  from public.producers
  where id = p_producer_id
    and removed_at is null
  for share;

  return v_member_id;
end;
$$;

-- 「生産者」が用意する読み取り(SYS-043)。生産者の会員の id を返す。役割が外れた生産者でも返す。記録にない生産者では、null を返す。
-- 「会員とログイン」が、生産者の詳細(SCR-048)に示す、手段を消した記録を読むときに呼ぶ。
-- 生産者の表を読むため、定義した者(postgres)の権限で動かす。データの口からは呼べない(ほかの関数の中で使う)。
create function public.producer_member_id(p_producer_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select member_id
  from public.producers
  where id = p_producer_id;
$$;

-- 管理者が、生産者の2段階認証の手段の登録をすべて消す(SCR-048。FR-234、FR-245、FR-254、FR-228)。
-- Next.js のアプリが、求めのたびの確かめ(AUTH-030)のあと、管理用の鍵で呼ぶ。オーナーとスタッフの両方が使える(FR-234)。
-- Supabase の認証の管理用の操作ではなく、この関数1つで消す。管理用の操作は、手段を1つずつ消す呼び出しで、
-- データベースとは別の書き込みになり、途中で失敗すると、手段が消えたのにログインの状態が残る(FR-245 に反する)か、
-- 消した記録があるのに手段が残るためである(AUTH-024、AUTH-031)。
-- 消す相手は、生産者の id から、この関数の中で決める。会員やアカウントの id を受け取ると、生産者でない会員の手段を消す求めを
-- 作れるためである(AUTH-041)。
-- (1) この画面が、ログインを終えた、外されていない管理者であることを確かめる。
-- (2) 相手が、役割が外れていない生産者で、退会していない会員であることを確かめ、その行を押さえる。
-- (3) その人の手段の書き込みを、本人の削除(account_remove_second_factor)と順に並べる(同じ鍵を使う)。
-- (4) その人の手段の challenge の行を、先に押さえる。Supabase の認証の2段階目の確認(supabase/auth v2.198.0 の verifyTOTPFactor)は、
--     1つの書き込みの中で、challenge を書き換え、そのあとで、手段(未確認の手段を確認済みにする、未確認の手段を消す)と
--     ログインの状態を書き換える。手段の行を先に消すと、challenge を消すところで確認の書き込みを待ち、
--     確認の書き込みは手段の行を待って、互いに待ち合って止まる(PostgreSQL が片方を取り消す)。同じ順に押さえ、進んでいる確認が
--     終わるのを、何も押さえていない状態で待つ。押さえたあとに作られた challenge では、この待ち合いは残る。
--     そのときも、取り消された側は何も書き換えておらず、もう一度行えばよい。
-- (5) 確認済みの手段がないときは、何も消さず、記録も知らせも作らない。外す守りがないためである。
--     続けて2回呼ばれたときも、2回目はここで止まり、記録と知らせは1件だけになる。
-- (6) 手段の行を、確認済みと未確認のすべて消す(その手段の challenge は、外部キーで消える)。
-- (7) その人のログインの状態を、Supabase の認証の記録とサイトの記録の両方から、すべて消す
--     (リフレッシュトークンと amr_claims は、外部キーで消える)。ログインの途中のものも消す。
-- (8) 消した記録(ENT-004)を作り、削除の知らせ(IF-089)を1件記録する。
-- 2段階目のコードの間違いの数(AUTH-028)は、0に戻さない。他人がコードを間違え続けていたときに、その制限まで外さないためである。
-- 返す値: status は removed(消した)、no_factors(確認済みの手段がない)、not_producer(相手が、役割のある生産者でない)、
-- rejected(この画面が、ログインを終えた管理者でない)。notification_ids は、removed のときに記録した知らせの id である。
-- auth.sessions と auth.mfa_factors を書き換えるため、定義した者(postgres)の権限で動かす。
create function public.account_admin_remove_second_factors(
  p_session_id uuid,
  p_auth_user_id uuid,
  p_producer_id uuid
)
returns public.account_second_factor_completion
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id uuid;
  v_member_id uuid;
  v_target_auth_user_id uuid;
  v_removal_id uuid;
  v_notification_id uuid;
begin
  if not public.account_lock_signed_in_session(p_session_id, p_auth_user_id) then
    return row('rejected', '{}')::public.account_second_factor_completion;
  end if;

  -- 管理者の行は、上の確かめの中で共有で押さえてあるため、確かめたあとに外されない。
  select a.admin_id into v_admin_id
  from public.admin_find_account(p_auth_user_id) a
  where a.admin_id is not null
    and a.removed_at is null;

  if v_admin_id is null then
    return row('rejected', '{}')::public.account_second_factor_completion;
  end if;

  v_member_id := public.producer_lock_active_member(p_producer_id);
  if v_member_id is null then
    return row('not_producer', '{}')::public.account_second_factor_completion;
  end if;

  select auth_user_id into v_target_auth_user_id
  from public.members
  where id = v_member_id
    and withdrawn_at is null
  for share;

  if v_target_auth_user_id is null then
    return row('not_producer', '{}')::public.account_second_factor_completion;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('account_second_factor:' || v_target_auth_user_id::text, 0));

  perform 1
  from auth.mfa_challenges c
  where c.factor_id in (select f.id from auth.mfa_factors f where f.user_id = v_target_auth_user_id)
  order by c.id
  for update of c;

  if public.account_verified_factor_count(v_target_auth_user_id) = 0 then
    return row('no_factors', '{}')::public.account_second_factor_completion;
  end if;

  delete from auth.mfa_factors
  where user_id = v_target_auth_user_id;

  delete from auth.sessions
  where user_id = v_target_auth_user_id;

  delete from public.login_sessions
  where auth_user_id = v_target_auth_user_id;

  insert into public.second_factor_removals (removed_member_id, removed_by_admin_id)
  values (v_member_id, v_admin_id)
  returning id into v_removal_id;

  v_notification_id := gen_random_uuid();
  insert into public.sent_notifications (id, kind, recipient_member_id, second_factor_removal_id)
  values (v_notification_id, 'second_factor_all_removed', v_member_id, v_removal_id);

  return row('removed', array[v_notification_id])::public.account_second_factor_completion;
end;
$$;

grant execute on function public.account_admin_remove_second_factors(uuid, uuid, uuid) to service_role;

-- 生産者の2段階認証の手段を消した記録(ENT-004)を、新しい順に返す(SCR-048、SCR-007。FR-254)。役割が外れた生産者の記録も返す。
-- 操作した管理者のメールアドレスは、管理者の Supabase の認証のアカウントのものである。アカウントが消えているとき
-- (外したスタッフ。AUTH-035)は、空である。外したスタッフの写したメールアドレス(AUTH-036)を示すのは、
-- スタッフを外す機能(写す列)を作るときに、この関数に足す(率を変えた記録を読む producer_list_fee_rate_changes と同じ扱い)。
-- 管理者だけが読める。Next.js のアプリが、その人のログインの状態で呼ぶ(AUTH-040)。ログインを終えた管理者でないときは、行を返さない。
-- 記録、管理者、Supabase の認証のアカウントの表を読むため、定義した者(postgres)の権限で動かす。
create function public.account_list_producer_second_factor_removals(p_producer_id uuid)
returns table (
  removed_at timestamptz,
  removed_by_email text
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.removed_at, u.email::text
  from public.second_factor_removals r
  join public.admins a on a.id = r.removed_by_admin_id
  left join auth.users u on u.id = a.auth_user_id
  where r.removed_member_id = public.producer_member_id(p_producer_id)
    and public.account_current_admin_id() is not null
  order by r.removed_at desc, r.id;
$$;

grant execute on function public.account_list_producer_second_factor_removals(uuid) to authenticated;
