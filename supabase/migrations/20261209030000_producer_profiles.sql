-- 生産者の公開の情報(Issue #326)。生産者のページの情報(FR-014)、特定商取引法に基づく表記(FR-012)、発送元の都道府県(FR-028)を、
-- 生産者の表(ENT-005)とは別の、公開する項目だけを持つ表に置き、だれでも読めるようにする。
-- 生産者の表の行ごとの決まりは、自分の行だけを通す形のまま広げない(20261208090000_signed_in_reads.sql の注記)。
-- 行ごとの決まりは列を分けられず、広げると、アプリケーション手数料の率や Stripe のアカウントの ID まで読めるためである。
-- 作りの決定は、議事録_2026_1209 と Issue #326 にある。
-- 行ごとの決まりと、ほかのデータベースの関数の中だけで使う、定義した者の権限で動く関数(今の生産者の id、今の管理者の id)は、データの口に出さない
-- private のスキーマに移す(開発の進め方(CONTRIBUTING.md)の「手元の Supabase」)。

-- 行ごとの決まりと、ほかのデータベースの関数の中だけで使う、定義した者の権限で動く関数を置くスキーマ。データの口(supabase/config.toml の [api] の schemas)に
-- 出さないため、データの口の RPC からは呼べない(Supabase の公式ページ「Row Level Security」の「Use security definer functions」)。
-- 行ごとの決まりの中で呼ぶには、求めの立場に、スキーマの使用と関数の実行の権限が要る。
create schema private;
grant usage on schema private to anon, authenticated;

-- 今のログインの状態の会員が、役割が外れていない生産者なら、その生産者の id を返す。そうでないときは null を返す。
-- 20261208090000_signed_in_reads.sql で public に作ったものを、ここに移す。サイトからは呼ばず、行ごとの決まりと、
-- 公開の情報の書き込みの関数の中だけで使うためである。
-- 会員の id は、account_current_member_id で決める。ログインの状態が記録にあり、2段階目を終え(生産者は2段階認証が要る。AUTH-013)、
-- 退会していない会員のときだけ、値が返る(AUTH-030、AUTH-040)。
-- 役割が外れた生産者には返さない。役割が外れた生産者はログインできないと決めているためである(TRN-045)。
-- 生産者の表を読むため、定義した者(postgres)の権限で動かす。
create function private.producer_current_producer_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.producers p
  where p.member_id = public.account_current_member_id()
    and p.removed_at is null;
$$;

grant execute on function private.producer_current_producer_id() to authenticated;

drop policy producers_select_own on public.producers;

create policy producers_select_own on public.producers
  for select
  to authenticated
  using (id = (select private.producer_current_producer_id()));

drop function public.producer_current_producer_id();

-- 今のログインの状態が、ログインを終えた、外されていない管理者なら、その管理者の id を返す。そうでないときは null を返す。
-- 20261202080000_second_factor.sql で public に作ったもの(中身は同じ)を、ここに移す。サイトからは呼ばず、行ごとの決まりと、
-- 管理者だけが読む関数の中だけで使うためである。管理者の表とログインの状態の表を読むため、定義した者(postgres)の権限で動かす。
create function private.account_current_admin_id()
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

grant execute on function private.account_current_admin_id() to authenticated;

drop policy admins_select_admin on public.admins;

create policy admins_select_admin on public.admins
  for select
  to authenticated
  using ((select private.account_current_admin_id()) is not null);

-- 管理者だけが読む関数を、private の関数を呼ぶ形に置き換える(中身はほかに変えない。権限は create or replace で残る)。
create or replace function public.producer_list_open_invitations()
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
    and private.account_current_admin_id() is not null
  group by i.id
  order by max(l.created_at) desc, i.id;
$$;

create or replace function public.account_list_producer_second_factor_removals(p_producer_id uuid)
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
    and private.account_current_admin_id() is not null
  order by r.removed_at desc, r.id;
$$;

create or replace function public.producer_list_producers()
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
  where private.account_current_admin_id() is not null
  order by p.created_at desc, p.id;
$$;

create or replace function public.producer_get_detail(p_producer_id uuid)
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
  join public.admins a on a.id = private.account_current_admin_id()
  where p.id = p_producer_id;
$$;

create or replace function public.producer_list_fee_rate_changes(p_producer_id uuid)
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
    and private.account_current_admin_id() is not null
  order by c.changed_at desc, c.id;
$$;

drop function public.account_current_admin_id();

-- 生産者が、役割が外れていない生産者なら true を返す。公開の表の行ごとの決まりで使う(FR-163)。
-- ログインしていない人は生産者の表を読めないため、定義した者(postgres)の権限で動かす。
create function private.producer_is_active(p_producer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.producers
    where id = p_producer_id
      and removed_at is null
  );
$$;

grant execute on function private.producer_is_active(uuid) to anon, authenticated;

-- 生産者の公開の情報(ENT-005 のうち、公開する項目)。生産者1人につき1行。
-- 行は、生産者の役割が付くとき(生産者の表への追加)に、項目が空のまま作る(下のトリガー)。
-- ログインしていない人は生産者の表を読めないため、行がないと、情報を入れる前の生産者のページ(/producers/<生産者の id>。
-- Stripe のアカウントのウェブサイトの項目に入れている。IF-009)を開けないためである。
-- 役割が外れた生産者の行は消さず、その時点のまま残す(TRN-041、FR-166)。消すのは、生産者の行を消すとき(残す期間。NFR-006)である。
-- 文字の項目の長さと形は、Next.js のアプリの確かめ(src/modules/producer/profile.ts)と同じにする(SYS-017)。
create table public.producer_profiles (
  producer_id uuid primary key references public.producers (id) on delete cascade,
  -- 生産者のページの情報(FR-014)。どちらも、入れなくてよい。
  display_name text
    constraint producer_profiles_display_name_check
      check (display_name is null or (btrim(display_name) = display_name and char_length(display_name) between 1 and 50)),
  introduction text
    constraint producer_profiles_introduction_check
      check (introduction is null or (btrim(introduction) = introduction and char_length(introduction) between 1 and 2000)),
  -- 特定商取引法に基づく表記(FR-012)。個人か法人か。
  seller_type text
    constraint producer_profiles_seller_type_check check (seller_type in ('individual', 'corporation')),
  -- 氏名(名称)。
  seller_name text
    constraint producer_profiles_seller_name_check
      check (seller_name is null or (btrim(seller_name) = seller_name and char_length(seller_name) between 1 and 100)),
  -- 法人のときの、代表者または通信販売の業務の責任者の氏名。個人のときは空。
  representative_name text
    constraint producer_profiles_representative_name_check
      check (
        representative_name is null
        or (btrim(representative_name) = representative_name and char_length(representative_name) between 1 and 50)
      ),
  -- 住所(郵便番号から)。
  address text
    constraint producer_profiles_address_check
      check (address is null or (btrim(address) = address and char_length(address) between 1 and 200)),
  -- 数字10桁か11桁で、0で始まる。ハイフンは、Next.js のアプリが外してから渡す(送り先の住所と同じ)。
  phone text
    constraint producer_profiles_phone_check check (phone is null or phone ~ '^0[0-9]{9,10}$'),
  -- 引渡時期。注文から何日以内に発送するか。注文から30日を超えて発送する商品は売れないため(FR-027)、30日まで。
  delivery_days smallint
    constraint producer_profiles_delivery_days_check check (delivery_days between 1 and 30),
  -- 発送元の都道府県(FR-028)。JIS X 0401 の都道府県の番号。送料の計算(FR-032)で、ログインしていない人の商品ページでも使う。
  shipping_prefecture_code smallint
    constraint producer_profiles_shipping_prefecture_code_check check (shipping_prefecture_code between 1 and 47),
  updated_at timestamptz not null default now(),
  -- 表記は、まだ入れていない(すべて空)か、必要な項目がすべて入っているかのどちらかにする(FR-012)。
  -- 代表者または責任者の氏名は、法人のときだけ入れ、個人のときは空にする。
  constraint producer_profiles_legal_notice_check check (
    (
      seller_type is null and seller_name is null and representative_name is null
      and address is null and phone is null and delivery_days is null
    )
    or (
      seller_type is not null and seller_name is not null and address is not null
      and phone is not null and delivery_days is not null
      and (seller_type = 'corporation') = (representative_name is not null)
    )
  )
);

alter table public.producer_profiles enable row level security;

-- 公開の情報は、役割が外れていない生産者の行だけを、だれでも読める(「読み書きできる範囲」の「生産者と商品」、FR-163)。
-- 管理者は、役割が外れた生産者の行も読める(FR-196)。役割が外れた生産者の表記を、注文の購入者が開くこと(FR-166)は、
-- 注文の画面を作る機能(注文と仮押さえ)で、注文のモジュールが用意した読み取りから行う。
-- 表への書き込みの権限は、どの立場にも出さない。生産者は、下の書き込みの関数で、自分の行だけを書く。
grant select on public.producer_profiles to anon, authenticated;

create policy producer_profiles_select_active on public.producer_profiles
  for select
  to anon, authenticated
  using (private.producer_is_active(producer_id));

create policy producer_profiles_select_admin on public.producer_profiles
  for select
  to authenticated
  using ((select private.account_current_admin_id()) is not null);

-- 生産者の役割が付いたときに、公開の情報の行を、項目が空のまま作る。生産者の表に行を足すのは、招待への同意の関数
-- (producer_accept_invitation)だけで、同じトランザクションで作られる。
create function public.producer_profiles_create_row()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.producer_profiles (producer_id) values (new.id);
  return new;
end;
$$;

create trigger producer_profiles_create_row
  after insert on public.producers
  for each row
  execute function public.producer_profiles_create_row();

-- 今いる生産者(役割が外れた生産者を含む)の行を作る。
insert into public.producer_profiles (producer_id)
select id from public.producers;

-- 書き込みの関数は、ログインしている生産者が、その人のログインの状態で呼ぶ(AUTH-040)。関数は、今のログインの状態が、
-- 役割が外れていない生産者のものであることを確かめ、その生産者の行だけを書く(AUTH-039)。表への書き込みの権限がないため、
-- 定義した者(postgres)の権限で動かす。
-- 返す値: saved(保存した)、invalid(入力が決まりに合わない)、not_producer(ログインを終えた、役割が外れていない生産者でない)。
-- 入力の確かめは Next.js のアプリでも行い、ここでは表の決まり(check)で、もう一度確かめる(SYS-017)。

-- 特定商取引法に基づく表記を保存する(FR-012)。氏名(名称)、住所、電話番号、引渡時期のどれかが空のときと、
-- 法人で代表者または責任者の氏名が空のときは、保存しない。個人のときは、代表者または責任者の氏名を空にして保存する。
create function public.producer_save_legal_notice(
  p_seller_type text,
  p_seller_name text,
  p_address text,
  p_phone text,
  p_delivery_days smallint,
  -- 法人のときの、代表者または通信販売の業務の責任者の氏名。個人のときは渡さない。
  p_representative_name text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_producer_id uuid := private.producer_current_producer_id();
begin
  if v_producer_id is null then
    return 'not_producer';
  end if;
  -- 個人か法人かがあれば、ほかの項目が欠けたときは、表の決まり(producer_profiles_legal_notice_check)が止める。
  -- 表の決まりは、すべて空(まだ入れていない)の形を通すため、すべて空で呼ばれたときに表記を消さないよう、ここで止める。
  if p_seller_type is null then
    return 'invalid';
  end if;

  begin
    update public.producer_profiles
    set seller_type = p_seller_type,
        seller_name = p_seller_name,
        representative_name = case when p_seller_type = 'corporation' then p_representative_name end,
        address = p_address,
        phone = p_phone,
        delivery_days = p_delivery_days,
        updated_at = now()
    where producer_id = v_producer_id;
  exception
    when check_violation then
      return 'invalid';
  end;
  if not found then
    raise exception 'producer_profile_missing';
  end if;
  return 'saved';
end;
$$;

grant execute on function public.producer_save_legal_notice(text, text, text, text, smallint, text) to authenticated;

-- 生産者のページの情報を保存する(FR-014)。どちらも、渡さないと空にする。
create function public.producer_save_page(
  p_display_name text default null,
  p_introduction text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_producer_id uuid := private.producer_current_producer_id();
begin
  if v_producer_id is null then
    return 'not_producer';
  end if;

  begin
    update public.producer_profiles
    set display_name = p_display_name,
        introduction = p_introduction,
        updated_at = now()
    where producer_id = v_producer_id;
  exception
    when check_violation then
      return 'invalid';
  end;
  if not found then
    raise exception 'producer_profile_missing';
  end if;
  return 'saved';
end;
$$;

grant execute on function public.producer_save_page(text, text) to authenticated;

-- 発送元の都道府県を保存する(FR-028)。空にはできない。
create function public.producer_save_shipping_origin(p_prefecture_code smallint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_producer_id uuid := private.producer_current_producer_id();
begin
  if v_producer_id is null then
    return 'not_producer';
  end if;
  if p_prefecture_code is null then
    return 'invalid';
  end if;

  begin
    update public.producer_profiles
    set shipping_prefecture_code = p_prefecture_code,
        updated_at = now()
    where producer_id = v_producer_id;
  exception
    when check_violation then
      return 'invalid';
  end;
  if not found then
    raise exception 'producer_profile_missing';
  end if;
  return 'saved';
end;
$$;

grant execute on function public.producer_save_shipping_origin(smallint) to authenticated;
