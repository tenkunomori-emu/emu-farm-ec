-- 送り先の住所(Issue #262)で使う表と関数。
-- 会員が、送り先の住所を複数保存し、更新し、消せるようにし(FR-153)、そのうち1つをいつもの送り先にできるようにする(FR-154)。
-- 作りの決定は、Issue #262 の「補足」と、議事録_2026_1203 の【送り先の住所と、会員の退会の作りの範囲】にある。

-- 送り先の住所(ENT-002)。会員が退会したときに消す処理は、会員の退会の Issue で作る(NFR-008)。
-- 会員の行は退会しても残る(AUTH-034)ため、外部キーで消える形にはしない。
create table public.member_addresses (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members (id),
  recipient_name text not null
    constraint member_addresses_recipient_name_check
      check (btrim(recipient_name) = recipient_name and char_length(recipient_name) between 1 and 50),
  -- 数字7桁。ハイフンは、Next.js のアプリが外してから渡す。
  postal_code text not null
    constraint member_addresses_postal_code_check check (postal_code ~ '^[0-9]{7}$'),
  -- JIS X 0401 の都道府県の番号。送料の計算(FR-040、ENT-010)で、運賃表の地域に結び付ける。
  prefecture_code smallint not null
    constraint member_addresses_prefecture_code_check check (prefecture_code between 1 and 47),
  -- 市区町村と番地。
  address_line text not null
    constraint member_addresses_address_line_check
      check (btrim(address_line) = address_line and char_length(address_line) between 1 and 100),
  -- 建物名など。ないときは空(null)。
  building text
    constraint member_addresses_building_check
      check (building is null or (btrim(building) = building and char_length(building) between 1 and 100)),
  -- 数字10桁か11桁で、0で始まる。ハイフンは、Next.js のアプリが外してから渡す。
  phone text not null
    constraint member_addresses_phone_check check (phone ~ '^0[0-9]{9,10}$'),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- いつもの送り先は、会員ごとに1つまで(FR-154)。
create unique index member_addresses_default_idx
  on public.member_addresses (member_id)
  where is_default;

create index member_addresses_member_idx on public.member_addresses (member_id);

alter table public.member_addresses enable row level security;

-- 送り先の住所は、その会員だけが読み、書き、消せる(「読み書きできる範囲」の「会員のもの」)。
-- サイトは、ログインした会員のトークンで読み書きし、データベースでも二重に守る(SYS-018)。
grant select, insert, update, delete on public.member_addresses to authenticated;

create policy member_addresses_select_own on public.member_addresses
  for select
  to authenticated
  using (member_id = (select public.account_current_member_id()));

create policy member_addresses_insert_own on public.member_addresses
  for insert
  to authenticated
  with check (member_id = (select public.account_current_member_id()));

create policy member_addresses_update_own on public.member_addresses
  for update
  to authenticated
  using (member_id = (select public.account_current_member_id()))
  with check (member_id = (select public.account_current_member_id()));

create policy member_addresses_delete_own on public.member_addresses
  for delete
  to authenticated
  using (member_id = (select public.account_current_member_id()));

-- 同じ会員の、送り先の住所の書き込みは、会員ごとのロック(pg_advisory_xact_lock)で順に並べる。
-- 2つの画面で同時に保存しても20件を超えず、同時にいつもの送り先を替えても2つにならないようにするためである。
-- 会員の表は、会員が書き換えられない(行の排他には UPDATE の権限が要る)ため、行の排他は使わない。
-- ロックの鍵は 'member_addresses:' と会員の id から作り、どの関数とトリガーでも同じにする。

-- 保存できるのは、1人20件まで(議事録_2026_1203)。贈り先という他人の個人情報を、限りなく持たないためである。
-- 関数を通さずに表へ書き込んでも超えないよう、トリガーで確かめる。
create function public.member_addresses_check_limit()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('member_addresses:' || new.member_id::text, 0));
  if (select count(*) from public.member_addresses where member_id = new.member_id) >= 20 then
    raise exception 'member_addresses_limit' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger member_addresses_check_limit
  before insert on public.member_addresses
  for each row
  execute function public.member_addresses_check_limit();

-- 書き込みの結果。status: saved(保存した)、limit_reached(20件ある)、not_found(この画面の会員の住所にない)、
-- not_signed_in(ログインを終えた会員でない)。address_id は、saved のときの住所の id である。
create type public.member_address_result as (
  status text,
  address_id uuid
);

-- 送り先の住所を保存する。p_make_default が true のときは、前のいつもの送り先を外し、この住所をいつもの送り先にする。
create function public.member_add_address(
  p_recipient_name text,
  p_postal_code text,
  p_prefecture_code smallint,
  p_address_line text,
  p_phone text,
  p_make_default boolean,
  -- 建物名など。ないときは渡さない(空)。
  p_building text default null
)
returns public.member_address_result
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_member_id uuid := public.account_current_member_id();
  v_address_id uuid;
begin
  if v_member_id is null then
    return row('not_signed_in', null)::public.member_address_result;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('member_addresses:' || v_member_id::text, 0));

  if (select count(*) from public.member_addresses where member_id = v_member_id) >= 20 then
    return row('limit_reached', null)::public.member_address_result;
  end if;

  if p_make_default then
    update public.member_addresses
    set is_default = false, updated_at = now()
    where member_id = v_member_id and is_default;
  end if;

  insert into public.member_addresses (
    member_id, recipient_name, postal_code, prefecture_code, address_line, building, phone, is_default
  )
  values (
    v_member_id, p_recipient_name, p_postal_code, p_prefecture_code, p_address_line, p_building, p_phone,
    p_make_default
  )
  returning id into v_address_id;

  return row('saved', v_address_id)::public.member_address_result;
end;
$$;

-- 送り先の住所を更新する。p_make_default が true のときは、この住所をいつもの送り先にする。
-- false のときに、この住所がいつもの送り先なら、いつもの送り先なしにする(画面のチェックを外したとき)。
create function public.member_update_address(
  p_address_id uuid,
  p_recipient_name text,
  p_postal_code text,
  p_prefecture_code smallint,
  p_address_line text,
  p_phone text,
  p_make_default boolean,
  -- 建物名など。ないときは渡さない(空)。
  p_building text default null
)
returns public.member_address_result
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_member_id uuid := public.account_current_member_id();
begin
  if v_member_id is null then
    return row('not_signed_in', null)::public.member_address_result;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('member_addresses:' || v_member_id::text, 0));

  perform 1 from public.member_addresses where id = p_address_id and member_id = v_member_id;
  if not found then
    return row('not_found', null)::public.member_address_result;
  end if;

  if p_make_default then
    update public.member_addresses
    set is_default = false, updated_at = now()
    where member_id = v_member_id and is_default and id <> p_address_id;
  end if;

  update public.member_addresses
  set recipient_name = p_recipient_name,
      postal_code = p_postal_code,
      prefecture_code = p_prefecture_code,
      address_line = p_address_line,
      building = p_building,
      phone = p_phone,
      is_default = p_make_default,
      updated_at = now()
  where id = p_address_id and member_id = v_member_id;

  return row('saved', p_address_id)::public.member_address_result;
end;
$$;

-- 送り先の住所を、いつもの送り先にする。前のいつもの送り先は外れる。
create function public.member_set_default_address(p_address_id uuid)
returns public.member_address_result
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_member_id uuid := public.account_current_member_id();
begin
  if v_member_id is null then
    return row('not_signed_in', null)::public.member_address_result;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('member_addresses:' || v_member_id::text, 0));

  perform 1 from public.member_addresses where id = p_address_id and member_id = v_member_id;
  if not found then
    return row('not_found', null)::public.member_address_result;
  end if;

  update public.member_addresses
  set is_default = false, updated_at = now()
  where member_id = v_member_id and is_default and id <> p_address_id;

  update public.member_addresses
  set is_default = true, updated_at = now()
  where id = p_address_id and member_id = v_member_id and not is_default;

  return row('saved', p_address_id)::public.member_address_result;
end;
$$;

-- 送り先の住所を消す。いつもの送り先を消したときは、いつもの送り先なしにし、ほかの住所を自動で選ばない
-- (最初の住所が贈り先のことがあり、気づかずに贈り先が選ばれないようにするため。議事録_2026_1203)。
create function public.member_delete_address(p_address_id uuid)
returns public.member_address_result
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_member_id uuid := public.account_current_member_id();
begin
  if v_member_id is null then
    return row('not_signed_in', null)::public.member_address_result;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('member_addresses:' || v_member_id::text, 0));

  delete from public.member_addresses where id = p_address_id and member_id = v_member_id;
  if not found then
    return row('not_found', null)::public.member_address_result;
  end if;

  return row('saved', p_address_id)::public.member_address_result;
end;
$$;

grant execute on function public.member_add_address(text, text, smallint, text, text, boolean, text) to authenticated;
grant execute on function public.member_update_address(uuid, text, text, smallint, text, text, boolean, text)
  to authenticated;
grant execute on function public.member_set_default_address(uuid) to authenticated;
grant execute on function public.member_delete_address(uuid) to authenticated;
