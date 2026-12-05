-- 生産者の Stripe のアカウント(Issue #270)で使う関数。
-- 生産者の役割を付けたあとに、生産者の Stripe のアカウントを作り(IF-009、TRN-034)、その ID を生産者(ENT-005)に記録する。
-- Stripe を呼ぶのは「Stripe の窓口」で、記録するのは、データを持つ「生産者」である(SYS-046)。
-- 作れなかった生産者は、1時間ごとの処理で作り直す(OPS-030〜OPS-032)。

-- Stripe のアカウントを作ろうとした最後の日時。作り直しの順を決めるために使う。
alter table public.producers add column stripe_account_attempted_at timestamptz;

-- Stripe のアカウントがまだない生産者を、上限の数まで選び、作ろうとした日時を入れて返す(OPS-031)。
-- p_producer_id を渡したときは、その生産者だけを選ぶ(同意の確定のあとに、同意した生産者のアカウントを作るとき)。
-- 一度も試していない生産者を先に、次に試した日時の古い順に選ぶ。作れない生産者が残っても、ほかの生産者が後回しにならないようにするためである。
-- 5分以内に選ばれた生産者は選ばない。同じ処理が重なって動いても、同じ生産者を二重に扱わないためである(OPS-032)。
-- 選ばれたまま処理が止まった生産者は、5分たつと、また選ばれる。役割が外れた生産者には作らない。
-- 生産者の表に書くため、定義した者(postgres)の権限で動かす。
create function public.producer_claim_pending_stripe_accounts(p_limit integer, p_producer_id uuid default null)
returns setof uuid
language sql
security definer
set search_path = ''
as $$
  update public.producers p
  set stripe_account_attempted_at = now()
  from (
    select id
    from public.producers
    where stripe_account_id is null
      and removed_at is null
      and (stripe_account_attempted_at is null or stripe_account_attempted_at < now() - interval '5 minutes')
      and (p_producer_id is null or id = p_producer_id)
    order by stripe_account_attempted_at nulls first, created_at, id
    limit p_limit
    for no key update skip locked
  ) c
  where p.id = c.id
  returning p.id;
$$;

grant execute on function public.producer_claim_pending_stripe_accounts(integer, uuid) to service_role;

-- 招待のリンクの値から、その招待で役割を付けた生産者の id を返す。ないときは null を返す。
-- 同意の確定のあとに、同意した生産者の Stripe のアカウントを作るために使う。
-- 期限のあるリンクの表を読むため、定義した者(postgres)の権限で動かす。
create function public.producer_find_by_invitation_token(p_token_hash bytea)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.expiring_links l
  join public.producers p on p.invitation_id = l.producer_invitation_id
  where l.token_hash = p_token_hash
    and l.purpose = 'producer_invitation';
$$;

grant execute on function public.producer_find_by_invitation_token(bytea) to service_role;

-- 生産者に、Stripe のアカウントの ID を記録する。返す値:
--   recorded: 記録した。
--   already_recorded: 同じ ID が、すでに記録されている(同じ処理が重なったとき。OPS-032)。何も変えない。
--   conflict: 違う ID が、すでに記録されている。何も変えない。
--   not_found: 生産者がない。
-- ID は、まだ空のときだけ書く。役割が外れたあとでも書く(Stripe にはアカウントができているため、記録を失わないようにする)。
-- 生産者の表に書くため、定義した者(postgres)の権限で動かす。
create function public.producer_record_stripe_account(p_producer_id uuid, p_account_id text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current text;
begin
  if p_account_id is null or p_account_id not like 'acct\_%' then
    raise exception 'Stripe のアカウントの ID の形が正しくありません: %', p_account_id;
  end if;

  select stripe_account_id into v_current
  from public.producers
  where id = p_producer_id
  for no key update;

  if not found then
    return 'not_found';
  end if;

  if v_current is null then
    update public.producers
    set stripe_account_id = p_account_id
    where id = p_producer_id;
    return 'recorded';
  end if;

  if v_current = p_account_id then
    return 'already_recorded';
  end if;

  return 'conflict';
end;
$$;

grant execute on function public.producer_record_stripe_account(uuid, text) to service_role;
