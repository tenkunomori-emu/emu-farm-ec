-- 生産者の一覧と詳細、アプリケーション手数料の率の変更(Issue #320)で使う表と関数。
-- 管理者が、生産者の一覧(SCR-047)から生産者の詳細(SCR-048)を開き、登録の情報を見る(FR-196)。
-- オーナーが、生産者ごとのアプリケーション手数料の率を変え(FR-015)、変えた記録を残す(FR-279)。

-- 率を変えた記録(ENT-033)。データを持つのは「生産者」である(SYS-034)。
-- 操作したオーナーは、メールアドレスではなく、管理者(ENT-025)の1件を指す(AUTH-036)。
-- 書き込みは、率を変える関数(producer_change_fee_rate)だけが行う。
create table public.producer_fee_rate_changes (
  id uuid primary key default gen_random_uuid(),
  producer_id uuid not null references public.producers (id),
  changed_by_admin_id uuid not null references public.admins (id),
  previous_percent numeric(5, 2) not null,
  new_percent numeric(5, 2) not null
    constraint producer_fee_rate_changes_new_percent_check check (new_percent >= 0 and new_percent < 100),
  changed_at timestamptz not null default now(),
  constraint producer_fee_rate_changes_changed_check check (previous_percent <> new_percent)
);

create index producer_fee_rate_changes_producer_idx
  on public.producer_fee_rate_changes (producer_id, changed_at desc);

alter table public.producer_fee_rate_changes enable row level security;
grant select on public.producer_fee_rate_changes to service_role;

-- この画面が、ログインを終えた、外されていないオーナーのログインの状態なら、管理者の id を返す。そうでなければ null を返す。
-- 率を変えられるのは、オーナーだけである(FR-015、AUTH-039)。オーナーを引き継いだ前のオーナーも、ここで断る(FR-176)。
-- 管理者の行は、account_lock_signed_in_session の中で共有で押さえるため、確かめたあとに役割は変わらない。
-- データの口からは呼べない(ほかの関数の中で使う)。
-- ログインの状態と管理者の表を読むため、定義した者(postgres)の権限で動かす。
create function public.producer_lock_signed_in_owner(p_session_id uuid, p_auth_user_id uuid)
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
      and a.role = 'owner'
  );
end;
$$;

-- 生産者のアプリケーション手数料の率を変え、変えた記録を残す(SCR-048。FR-015、FR-279)。Next.js のアプリが、管理用の鍵で呼ぶ。
-- authenticated に付けないのは、ほかの書き込みの関数と同じく、この画面のログインの状態を、Next.js のアプリが確かめてから渡すためである。
-- (1) この画面が、ログインを終えた、外されていないオーナーであることを確かめる。
-- (2) 率が、0以上100未満、小数2桁までであることを確かめる(生産者の表の率と同じ範囲)。
-- (3) 生産者の行を押さえ、役割が外れていないことを確かめる。役割が外れた生産者は、注文を受けないため、率を変えない。
-- (4) 今の率と同じときは、何も変えず、記録も作らない。
-- (5) 率を変え、変えた記録(ENT-033)を作る。すでにある注文の手数料は、注文に記録した率で求めるため、変わらない(FR-043)。
-- 返す値: changed(変えた)、unchanged(今の率と同じ)、invalid_percent(範囲の外)、not_found(記録にない生産者)、
-- removed(役割が外れた生産者)、rejected(この画面が、ログインを終えたオーナーでない)。
-- 生産者の表を変えるため、定義した者(postgres)の権限で動かす。
create function public.producer_change_fee_rate(
  p_session_id uuid,
  p_auth_user_id uuid,
  p_producer_id uuid,
  p_percent numeric
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id uuid;
  v_previous numeric(5, 2);
  v_removed_at timestamptz;
begin
  v_admin_id := public.producer_lock_signed_in_owner(p_session_id, p_auth_user_id);
  if v_admin_id is null then
    return 'rejected';
  end if;

  if p_percent is null or p_percent < 0 or p_percent >= 100 or p_percent <> round(p_percent, 2) then
    return 'invalid_percent';
  end if;

  select application_fee_percent, removed_at
  into v_previous, v_removed_at
  from public.producers
  where id = p_producer_id
  for update;

  if not found then
    return 'not_found';
  end if;

  if v_removed_at is not null then
    return 'removed';
  end if;

  if v_previous = p_percent then
    return 'unchanged';
  end if;

  update public.producers
  set application_fee_percent = p_percent
  where id = p_producer_id;

  insert into public.producer_fee_rate_changes (producer_id, changed_by_admin_id, previous_percent, new_percent)
  values (p_producer_id, v_admin_id, v_previous, p_percent);

  return 'changed';
end;
$$;

grant execute on function public.producer_change_fee_rate(uuid, uuid, uuid, numeric) to service_role;

-- 生産者を、役割が付いた順(新しい順)に返す(SCR-047。FR-196)。役割が外れた生産者も返す。
-- 管理者だけが読める(「読み書きできる範囲」の「生産者と商品」)。Next.js のアプリが、その人のログインの状態で呼ぶ(AUTH-040)。
-- ログインを終えた管理者でないときは、行を返さない。
-- メールアドレスは、会員の Supabase の認証のアカウントのものである。アカウントが消えているときは、空である
-- (役割が外れた生産者のメールアドレスを写して示すのは、生産者の退会の Issue #278 で作る)。
-- 生産者、会員、Supabase の認証のアカウントの表を読むため、定義した者(postgres)の権限で動かす。
create function public.producer_list_producers()
returns table (
  producer_id uuid,
  email text,
  role_granted_at timestamptz,
  removed_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, u.email::text, p.created_at, p.removed_at
  from public.producers p
  join public.members m on m.id = p.member_id
  left join auth.users u on u.id = m.auth_user_id
  where public.account_current_admin_id() is not null
  order by p.created_at desc, p.id;
$$;

grant execute on function public.producer_list_producers() to authenticated;

-- 生産者の詳細(SCR-048)に示す、生産者の登録の情報を返す(FR-196)。役割が外れた生産者も返す。
-- viewer_is_owner は、この画面の管理者がオーナーかで、率を変える欄を示すかに使う。率を変えるときは、書き込みの関数が、もう一度確かめる。
-- 管理者だけが読める。ログインを終えた管理者でないときと、記録にない生産者のときは、行を返さない。
-- メールアドレスの扱いは、producer_list_producers と同じである。
-- 生産者、会員、Supabase の認証のアカウント、管理者の表を読むため、定義した者(postgres)の権限で動かす。
create function public.producer_get_detail(p_producer_id uuid)
returns table (
  producer_id uuid,
  email text,
  terms_agreed_at timestamptz,
  role_granted_at timestamptz,
  removed_at timestamptz,
  application_fee_percent numeric,
  stripe_account_id text,
  stripe_payments_enabled boolean,
  stripe_requirements_due boolean,
  stripe_requirements_deadline timestamptz,
  stripe_payouts_enabled boolean,
  stripe_checked_at timestamptz,
  viewer_is_owner boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    u.email::text,
    p.terms_agreed_at,
    p.created_at,
    p.removed_at,
    p.application_fee_percent,
    p.stripe_account_id,
    p.stripe_payments_enabled,
    p.stripe_requirements_due,
    p.stripe_requirements_deadline,
    p.stripe_payouts_enabled,
    p.stripe_checked_at,
    a.role = 'owner'
  from public.producers p
  join public.members m on m.id = p.member_id
  left join auth.users u on u.id = m.auth_user_id
  join public.admins a on a.id = public.account_current_admin_id()
  where p.id = p_producer_id;
$$;

grant execute on function public.producer_get_detail(uuid) to authenticated;

-- 生産者の率を変えた記録(ENT-033)を、新しい順に返す(SCR-048、SCR-007。FR-279)。
-- 操作したオーナーのメールアドレスは、管理者の Supabase の認証のアカウントのものである。アカウントが消えているとき
-- (外したスタッフ。AUTH-035)は、空である。外したスタッフの写したメールアドレス(AUTH-036)を示すのは、
-- スタッフを外す機能(写す列)を作るときに、この関数に足す。それまでは、外したスタッフがいないため、空にならない。
-- 管理者だけが読める。ログインを終えた管理者でないときは、行を返さない。
-- 記録、管理者、Supabase の認証のアカウントの表を読むため、定義した者(postgres)の権限で動かす。
create function public.producer_list_fee_rate_changes(p_producer_id uuid)
returns table (
  changed_at timestamptz,
  previous_percent numeric,
  new_percent numeric,
  changed_by_email text
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.changed_at, c.previous_percent, c.new_percent, u.email::text
  from public.producer_fee_rate_changes c
  join public.admins a on a.id = c.changed_by_admin_id
  left join auth.users u on u.id = a.auth_user_id
  where c.producer_id = p_producer_id
    and public.account_current_admin_id() is not null
  order by c.changed_at desc, c.id;
$$;

grant execute on function public.producer_list_fee_rate_changes(uuid) to authenticated;
