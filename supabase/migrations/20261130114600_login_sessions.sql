-- ログインとログアウト(Issue #232)で使う表と関数。
-- ログインの状態(ENT-030)を作り、求めのたびに、データベースで確かめる(基本設計書の AUTH-029〜AUTH-031)。
-- 会員が自分の行を読む決まりも、ここで足す(AUTH-040)。

-- ログインの状態(ENT-030)。Supabase の認証のログインの状態のうち、サイトが受け付けるものだけを記録する。
-- 利用者は、直接は読めず、変えられない(基本設計書の「読み書きできる範囲」の「仕組みの記録」)。
-- 記録するのは、ログインの処理(管理用の鍵)だけである。消すのは、ログアウトの関数と、
-- ログインの状態を終わらせる出来事の関数である(AUTH-031)。
create table public.login_sessions (
  -- Supabase の認証のログインの状態の ID。アクセストークンの session_id と同じ値である
  -- (Supabase の公式ページ「User sessions」)。アクセストークンを新しくしても、変わらない。
  session_id uuid primary key,
  -- アカウントを消すと、そのアカウントのログインの状態も消える。
  auth_user_id uuid not null references auth.users (id) on delete cascade,
  -- 2段階目を終えた日時(AUTH-029)。2段階認証が要らない人は、空のままである。
  second_factor_verified_at timestamptz,
  created_at timestamptz not null default now()
);

create index login_sessions_auth_user_id_idx on public.login_sessions (auth_user_id);

alter table public.login_sessions enable row level security;
grant select, insert, delete on public.login_sessions to service_role;

-- パスワードを確かめたあとに、ログインの状態を記録する(AUTH-029)。
-- 記録するのは、退会していない会員を指しているアカウントだけである(AUTH-011、AUTH-012、AUTH-019)。
-- 確認を待っている申し込み(会員を指していないアカウント)と、退会した会員には、記録せず、rejected を返す。
-- 返す値: recorded(記録した)、rejected(記録しない)。
-- 会員の行を共有で押さえ、同じ時に退会の書き込みが進んでも、退会した会員のログインの状態が残らないようにする。
create function public.account_record_login(p_session_id uuid, p_auth_user_id uuid)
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

  if not found then
    return 'rejected';
  end if;

  insert into public.login_sessions (session_id, auth_user_id)
  values (p_session_id, p_auth_user_id);

  return 'recorded';
end;
$$;

grant execute on function public.account_record_login(uuid, uuid) to service_role;

-- 求めのたびの確かめ(AUTH-030)。ログインしている会員の id を返す。受け付けないときは、null を返す。
-- 受け付けるのは、アクセストークンの session_id が記録にあり、そのアカウントがアクセストークンの人と同じで、
-- 会員が退会していないときだけである。
-- 生産者の役割を持つ会員の2段階目を終えたかの条件は、生産者の役割と一緒に、2段階認証の Issue で足す
-- (Issue #232 の補足。今は、生産者の役割を持つ会員がいない)。
-- Next.js のアプリが、その人のログインの状態で呼び(AUTH-040)、行ごとの決まりも、この関数で確かめる。
-- ログインの状態の表を読むため、定義した者(postgres)の権限で動かす。
create function public.account_current_member_id()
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
    and m.withdrawn_at is null;
$$;

grant execute on function public.account_current_member_id() to authenticated;

-- ログアウト(AUTH-031 の表の「ログアウト」)。操作をした画面のログインの状態の記録だけを消す。
-- Next.js のアプリが、その人のログインの状態で呼ぶ(AUTH-040)。消すのは、アクセストークンの session_id と
-- 同じ記録だけであり、ほかの人と、同じ人のほかの画面の記録は、消せない。
-- Supabase の認証のログインの状態は、この関数を呼んだあとに、Next.js のアプリが終わらせる(AUTH-041)。
-- ログインの状態の表を変えるため、定義した者(postgres)の権限で動かす。
create function public.account_end_current_login()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.login_sessions
  where session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
    and auth_user_id = auth.uid();
$$;

grant execute on function public.account_end_current_login() to authenticated;

-- 会員(ENT-001)は、その会員だけが読める(「読み書きできる範囲」の「会員のもの」)。
-- 会員が変えられる項目は、まだない。変える操作を作るときに、その項目の権限と決まりを足す。
grant select on public.members to authenticated;

create policy members_select_own on public.members
  for select
  to authenticated
  using (id = (select public.account_current_member_id()));
