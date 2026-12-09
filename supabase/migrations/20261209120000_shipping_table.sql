-- 運賃表の管理(Issue #335)。管理者が、運賃表(地域ごとの都道府県、配送方法、発送元の地域と送り先の地域ごとの送料)を
-- 登録し、更新する(FR-029)。データを持つのは「商品と送料」である(SYS-035、SYS-048)。
-- 作りの決定は、議事録_2026_1209 と Issue #335 にある。
-- 最初のデータは入れない。運賃表は、管理者が画面で直すデータである。
-- 送料がない組み合わせの送り先と、どの地域にも入っていない都道府県の送り先への注文は、受け付けない(FR-283)。
-- 注文を断る処理は、商品ページの送料と合計、購入手続きで作る。

-- 運賃表の地域(ENT-010)。
create table public.shipping_zones (
  id uuid primary key default gen_random_uuid(),
  name text not null
    constraint shipping_zones_name_check check (btrim(name) = name and char_length(name) between 1 and 30),
  -- 画面に並べる順。小さいものを先に並べる。
  sort_order smallint not null
    constraint shipping_zones_sort_order_check check (sort_order between 0 and 999),
  created_at timestamptz not null default now(),
  constraint shipping_zones_name_key unique (name)
);

-- 都道府県が入る地域(ENT-010)。都道府県は、1つの地域にだけ入る(主キー)。行がない都道府県は、どの地域にも入っていない。
-- 都道府県が入っている地域は、消せない(外部キー)。消すと、その都道府県の送り先に送れなくなるためである。
create table public.shipping_zone_prefectures (
  -- JIS X 0401 の都道府県の番号。
  prefecture_code smallint primary key
    constraint shipping_zone_prefectures_prefecture_code_check check (prefecture_code between 1 and 47),
  zone_id uuid not null references public.shipping_zones (id)
);

create index shipping_zone_prefectures_zone_idx on public.shipping_zone_prefectures (zone_id);

-- 運賃表の配送方法(ENT-034)。商品は、ここから1つを選ぶ(FR-024。商品の表を作るマイグレーションで結ぶ)。
create table public.shipping_methods (
  id uuid primary key default gen_random_uuid(),
  name text not null
    constraint shipping_methods_name_check check (btrim(name) = name and char_length(name) between 1 and 30),
  sort_order smallint not null
    constraint shipping_methods_sort_order_check check (sort_order between 0 and 999),
  created_at timestamptz not null default now(),
  constraint shipping_methods_name_key unique (name)
);

-- 運賃表の送料(ENT-011)。配送方法、発送元の地域、送り先の地域ごとの、税込みの額(円)。
-- 行がない組み合わせには、送れない(FR-283)。0円は、送料がかからないことを表す。
-- 地域を消すと、その地域の送料も消える。送料が入っている配送方法は、消せない。
create table public.shipping_rates (
  shipping_method_id uuid not null references public.shipping_methods (id),
  from_zone_id uuid not null references public.shipping_zones (id) on delete cascade,
  to_zone_id uuid not null references public.shipping_zones (id) on delete cascade,
  amount integer not null
    constraint shipping_rates_amount_check check (amount between 0 and 99999),
  primary key (shipping_method_id, from_zone_id, to_zone_id)
);

create index shipping_rates_from_zone_idx on public.shipping_rates (from_zone_id);
create index shipping_rates_to_zone_idx on public.shipping_rates (to_zone_id);

-- 運賃表の版。1行だけを持ち、運賃表の書き込みが成功するたびに、1つ増える。行がないときは、版を0として扱う
-- (テストの道具が、すべての表の記録を消したあとでも、同じように動くため。tests/support/supabase.ts の resetDatabase)。
-- 管理の画面は、読み込んだときの版をフォームで送り、書き込みの関数は、今の版と違うときは保存しない。
-- 都道府県と送料の保存は、画面の値でまとめて置き換えるため、古い画面から保存すると、ほかの管理者があとから保存した値を消し、
-- 送れない送り先(FR-283)が、だれも気づかないままできる。これを防ぐ。
create table public.shipping_table_revision (
  id boolean primary key default true
    constraint shipping_table_revision_single_row_check check (id),
  revision bigint not null default 0
);

insert into public.shipping_table_revision default values;

-- 運賃表は、だれでも読める(「読み書きできる範囲」の「だれでも読めるもの」、FR-030)。
-- 書き込みの権限は、どの立場にも出さない。管理者は、下の書き込みの関数で書く。
alter table public.shipping_zones enable row level security;
alter table public.shipping_zone_prefectures enable row level security;
alter table public.shipping_methods enable row level security;
alter table public.shipping_rates enable row level security;
alter table public.shipping_table_revision enable row level security;

grant select on public.shipping_zones to anon, authenticated;
grant select on public.shipping_zone_prefectures to anon, authenticated;
grant select on public.shipping_methods to anon, authenticated;
grant select on public.shipping_rates to anon, authenticated;
grant select on public.shipping_table_revision to anon, authenticated;

create policy shipping_zones_select_all on public.shipping_zones
  for select to anon, authenticated using (true);
create policy shipping_zone_prefectures_select_all on public.shipping_zone_prefectures
  for select to anon, authenticated using (true);
create policy shipping_methods_select_all on public.shipping_methods
  for select to anon, authenticated using (true);
create policy shipping_rates_select_all on public.shipping_rates
  for select to anon, authenticated using (true);
create policy shipping_table_revision_select_all on public.shipping_table_revision
  for select to anon, authenticated using (true);

-- この画面が、ログインを終えた(2段階目を終えた)、外されていない管理者(オーナーまたはスタッフ)のログインの状態なら、
-- その管理者の id を返す。違うときは、null を返す。運賃表を変えられるのは、管理者である(FR-029、AUTH-039)。
-- アカウントの行と、ログインの状態を共有で押さえる(account_lock_signed_in_session)。
-- あわせて、運賃表の書き込みを、1つずつ順に行わせる。2人の管理者が同時に保存しても、片方の置き換えの途中の表を、もう片方が読まない。
-- 下の書き込みの関数の最初で使う(SYS-018)。データの口に出さない private のスキーマに置く。
create function private.product_lock_shipping_table_admin(p_session_id uuid, p_auth_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id uuid;
begin
  if not public.account_lock_signed_in_session(p_session_id, p_auth_user_id) then
    return null;
  end if;

  -- 管理者でないアカウントでは、admin_id が null で返る。外された管理者は、上の確かめでも断られる(二重の確かめ)。
  select a.admin_id into v_admin_id
  from public.admin_find_account(p_auth_user_id) a
  where a.removed_at is null;

  if v_admin_id is null then
    return null;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('product_shipping_table', 0));
  return v_admin_id;
end;
$$;

-- 運賃表の書き込みを始める。この画面が管理者でないときは rejected、画面を読み込んだときの版(p_revision)が今の版と違うときは
-- stale、書き込んでよいときは null を返す。下の書き込みの関数の最初で使う。
-- 版は、上の関数が書き込みを1つずつ順に行わせているため、確かめたあとに、ほかの書き込みでは変わらない。
create function private.product_begin_shipping_table_write(p_session_id uuid, p_auth_user_id uuid, p_revision bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.product_lock_shipping_table_admin(p_session_id, p_auth_user_id) is null then
    return 'rejected';
  end if;

  if p_revision is null
    or p_revision <> coalesce((select revision from public.shipping_table_revision where id), 0) then
    return 'stale';
  end if;
  return null;
end;
$$;

-- 運賃表の版を、1つ増やす。書き込みが成功したときに、下の書き込みの関数の最後で使う。行がないときは、1にする。
create function private.product_bump_shipping_table_revision()
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.shipping_table_revision (id, revision) values (true, 1)
  on conflict (id) do update set revision = public.shipping_table_revision.revision + 1;
$$;

-- 下の書き込みの関数は、Next.js のアプリが、管理用の鍵で呼ぶ(AUTH-041 の (2))。authenticated に付けないのは、
-- ほかの管理者の書き込みの関数と同じく、この画面のログインの状態を、Next.js のアプリが確かめてから渡すためである。
-- どの関数も、最初に、この画面が、ログインを終えた、外されていない管理者であることを確かめ、違うときは rejected を返す。
-- 次に、画面を読み込んだときの版(p_revision)を確かめ、今の版と違うときは、何も変えずに stale を返す。
-- 保存したとき、消したときは、版を1つ増やす。
-- 運賃表の表を書き換えるため、定義した者(postgres)の権限で動かす。

-- 地域を足す(p_zone_id が null)、または、名前と並び順を変える。
-- 返す値: saved(保存した)、invalid(名前か並び順が決まりに合わない)、duplicate(同じ名前の地域がある)、
-- not_found(記録にない地域)、stale、rejected。
create function public.product_save_shipping_zone(
  p_session_id uuid,
  p_auth_user_id uuid,
  p_zone_id uuid,
  p_name text,
  p_sort_order smallint,
  p_revision bigint
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refused text;
begin
  v_refused := private.product_begin_shipping_table_write(p_session_id, p_auth_user_id, p_revision);
  if v_refused is not null then
    return v_refused;
  end if;

  begin
    if p_zone_id is null then
      insert into public.shipping_zones (name, sort_order) values (p_name, p_sort_order);
    else
      update public.shipping_zones
      set name = p_name, sort_order = p_sort_order
      where id = p_zone_id;
      if not found then
        return 'not_found';
      end if;
    end if;
  exception
    when check_violation or not_null_violation then
      return 'invalid';
    when unique_violation then
      return 'duplicate';
  end;
  perform private.product_bump_shipping_table_revision();
  return 'saved';
end;
$$;

grant execute on function public.product_save_shipping_zone(uuid, uuid, uuid, text, smallint, bigint) to service_role;

-- 地域を消す。都道府県が入っている地域は、消さない。消した地域の送料は、一緒に消える。
-- 返す値: deleted(消した)、in_use(都道府県が入っている)、not_found(記録にない地域)、stale、rejected。
create function public.product_delete_shipping_zone(p_session_id uuid, p_auth_user_id uuid, p_zone_id uuid, p_revision bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refused text;
begin
  v_refused := private.product_begin_shipping_table_write(p_session_id, p_auth_user_id, p_revision);
  if v_refused is not null then
    return v_refused;
  end if;

  if exists (select 1 from public.shipping_zone_prefectures where zone_id = p_zone_id) then
    return 'in_use';
  end if;

  delete from public.shipping_zones where id = p_zone_id;
  if not found then
    return 'not_found';
  end if;
  perform private.product_bump_shipping_table_revision();
  return 'deleted';
end;
$$;

grant execute on function public.product_delete_shipping_zone(uuid, uuid, uuid, bigint) to service_role;

-- 都道府県が入る地域を、まとめて置き換える。p_assignments は、[{"prefecture_code": 1, "zone_id": "…"}, …] の形で、
-- 地域に入れる都道府県だけを渡す。渡さなかった都道府県は、どの地域にも入らない(その送り先には送れない。FR-283)。
-- 同じ都道府県を2回渡したとき、都道府県の番号が範囲の外のとき、記録にない地域を指したときは、何も変えない。
-- 返す値: saved(保存した)、invalid(渡した値が決まりに合わない)、stale、rejected。
create function public.product_replace_shipping_zone_prefectures(
  p_session_id uuid,
  p_auth_user_id uuid,
  p_assignments jsonb,
  p_revision bigint
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refused text;
begin
  v_refused := private.product_begin_shipping_table_write(p_session_id, p_auth_user_id, p_revision);
  if v_refused is not null then
    return v_refused;
  end if;

  if p_assignments is null or jsonb_typeof(p_assignments) <> 'array' then
    return 'invalid';
  end if;

  begin
    -- Supabase は、データの口の接続で、where のない delete を断る(safeupdate)。すべての行を消すため、where true を付ける。
    delete from public.shipping_zone_prefectures where true;
    insert into public.shipping_zone_prefectures (prefecture_code, zone_id)
    select a.prefecture_code, a.zone_id
    from jsonb_to_recordset(p_assignments) as a (prefecture_code smallint, zone_id uuid);
  exception
    -- ここで受けた誤りは、上の delete も取り消す(PL/pgSQL の例外のブロック)。
    when check_violation or not_null_violation or unique_violation or foreign_key_violation
      or invalid_text_representation or numeric_value_out_of_range or datatype_mismatch then
      return 'invalid';
  end;
  perform private.product_bump_shipping_table_revision();
  return 'saved';
end;
$$;

grant execute on function public.product_replace_shipping_zone_prefectures(uuid, uuid, jsonb, bigint) to service_role;

-- 配送方法を足す(p_shipping_method_id が null)、または、名前と並び順を変える。
-- 返す値: saved、invalid、duplicate(同じ名前の配送方法がある)、not_found(記録にない配送方法)、stale、rejected。
create function public.product_save_shipping_method(
  p_session_id uuid,
  p_auth_user_id uuid,
  p_shipping_method_id uuid,
  p_name text,
  p_sort_order smallint,
  p_revision bigint
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refused text;
begin
  v_refused := private.product_begin_shipping_table_write(p_session_id, p_auth_user_id, p_revision);
  if v_refused is not null then
    return v_refused;
  end if;

  begin
    if p_shipping_method_id is null then
      insert into public.shipping_methods (name, sort_order) values (p_name, p_sort_order);
    else
      update public.shipping_methods
      set name = p_name, sort_order = p_sort_order
      where id = p_shipping_method_id;
      if not found then
        return 'not_found';
      end if;
    end if;
  exception
    when check_violation or not_null_violation then
      return 'invalid';
    when unique_violation then
      return 'duplicate';
  end;
  perform private.product_bump_shipping_table_revision();
  return 'saved';
end;
$$;

grant execute on function public.product_save_shipping_method(uuid, uuid, uuid, text, smallint, bigint) to service_role;

-- 配送方法を消す。送料が入っている配送方法は、消さない(送料を空にして保存してから消す)。
-- 商品が使っている配送方法を消せないようにする決まりは、商品の表を作るマイグレーションで足す。
-- 返す値: deleted、in_use(送料が入っている)、not_found(記録にない配送方法)、stale、rejected。
create function public.product_delete_shipping_method(p_session_id uuid, p_auth_user_id uuid, p_shipping_method_id uuid, p_revision bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refused text;
begin
  v_refused := private.product_begin_shipping_table_write(p_session_id, p_auth_user_id, p_revision);
  if v_refused is not null then
    return v_refused;
  end if;

  if exists (select 1 from public.shipping_rates where shipping_method_id = p_shipping_method_id) then
    return 'in_use';
  end if;

  delete from public.shipping_methods where id = p_shipping_method_id;
  if not found then
    return 'not_found';
  end if;
  perform private.product_bump_shipping_table_revision();
  return 'deleted';
end;
$$;

grant execute on function public.product_delete_shipping_method(uuid, uuid, uuid, bigint) to service_role;

-- 1つの配送方法の送料を、まとめて置き換える。p_rates は、[{"from_zone_id": "…", "to_zone_id": "…", "amount": 1000}, …] の形で、
-- 額を入れた組み合わせだけを渡す。渡さなかった組み合わせは、行を持たない(その組み合わせには送れない。FR-283)。
-- 同じ組み合わせを2回渡したとき、額が範囲の外のとき、記録にない地域を指したときは、何も変えない。
-- 返す値: saved、invalid(渡した値が決まりに合わない)、not_found(記録にない配送方法)、stale、rejected。
create function public.product_replace_shipping_rates(
  p_session_id uuid,
  p_auth_user_id uuid,
  p_shipping_method_id uuid,
  p_rates jsonb,
  p_revision bigint
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refused text;
begin
  v_refused := private.product_begin_shipping_table_write(p_session_id, p_auth_user_id, p_revision);
  if v_refused is not null then
    return v_refused;
  end if;

  if not exists (select 1 from public.shipping_methods where id = p_shipping_method_id) then
    return 'not_found';
  end if;

  if p_rates is null or jsonb_typeof(p_rates) <> 'array' then
    return 'invalid';
  end if;

  begin
    delete from public.shipping_rates where shipping_method_id = p_shipping_method_id;
    insert into public.shipping_rates (shipping_method_id, from_zone_id, to_zone_id, amount)
    select p_shipping_method_id, r.from_zone_id, r.to_zone_id, r.amount
    from jsonb_to_recordset(p_rates) as r (from_zone_id uuid, to_zone_id uuid, amount integer);
  exception
    -- ここで受けた誤りは、上の delete も取り消す(PL/pgSQL の例外のブロック)。
    when check_violation or not_null_violation or unique_violation or foreign_key_violation
      or invalid_text_representation or numeric_value_out_of_range or datatype_mismatch then
      return 'invalid';
  end;
  perform private.product_bump_shipping_table_revision();
  return 'saved';
end;
$$;

grant execute on function public.product_replace_shipping_rates(uuid, uuid, uuid, jsonb, bigint) to service_role;
