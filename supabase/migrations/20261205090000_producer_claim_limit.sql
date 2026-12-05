-- 作り直す生産者を選ぶ関数が、上限より多くの生産者を選ぶことがある不具合を直す。
-- これまでの形(UPDATE … FROM (LIMIT と FOR NO KEY UPDATE SKIP LOCKED の付いた副問い合わせ))では、
-- PostgreSQL が、更新する表の行ごとに副問い合わせをやり直す実行の手順を選ぶことがある
-- (表の統計が、行がないときのままのときなど)。やり直した副問い合わせは、同じ文がすでに更新した行を飛ばし、
-- 次の行を選ぶため、上限を超えて選ばれる。
-- 選ぶ部分を WITH … AS MATERIALIZED に移し、1回だけ評価されるようにする。選ぶ条件と順は変えない。
create or replace function public.producer_claim_pending_stripe_accounts(p_limit integer, p_producer_id uuid default null)
returns setof uuid
language sql
security definer
set search_path = ''
as $$
  with c as materialized (
    select id
    from public.producers
    where stripe_account_id is null
      and removed_at is null
      and (stripe_account_attempted_at is null or stripe_account_attempted_at < now() - interval '5 minutes')
      and (p_producer_id is null or id = p_producer_id)
    order by stripe_account_attempted_at nulls first, created_at, id
    limit p_limit
    for no key update skip locked
  )
  update public.producers p
  set stripe_account_attempted_at = now()
  from c
  where p.id = c.id
  returning p.id;
$$;
