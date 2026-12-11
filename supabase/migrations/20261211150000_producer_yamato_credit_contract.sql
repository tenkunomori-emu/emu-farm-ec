-- 生産者の、ヤマト運輸との掛売り契約の有無(Issue #342。FR-286、ENT-005)。
-- 地域別の商品で、送り先が発送元と同じ都道府県のときに、同一都道府県内運賃を使うかを決めるために使う(FR-285)。
-- 発送元の都道府県と同じく、生産者の公開の情報(producer_profiles)に置く。ログインしていない人の商品ページで、地域別の送料を求めるためである
-- (基本設計書の「読み書きできる範囲」の「生産者と商品」)。購入者が見るページには示さない(議事録_2026_1211)。

-- 答えていないときは空。答えるまでは、契約があるものとして送料を求める(FR-286)。
alter table public.producer_profiles
  add column yamato_credit_contract boolean;

-- 書き込みの関数は、20261209030000_producer_profiles.sql の書き込みの関数と同じ形である。ログインしている生産者が、その人のログインの状態で
-- 呼び(AUTH-040)、関数は、今のログインの状態が、役割が外れていない生産者のものであることを確かめ、その生産者の行だけを書く(AUTH-039)。
-- 返す値: saved(保存した)、invalid(入力が決まりに合わない)、not_producer(ログインを終えた、役割が外れていない生産者でない)。

-- 掛売り契約の有無を保存する(FR-286)。答えたあとは、空(答えていない)に戻せない(ENT-005)。
create function public.producer_save_yamato_credit_contract(p_has_contract boolean)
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
  if p_has_contract is null then
    return 'invalid';
  end if;

  update public.producer_profiles
  set yamato_credit_contract = p_has_contract,
      updated_at = now()
  where producer_id = v_producer_id;
  if not found then
    raise exception 'producer_profile_missing';
  end if;
  return 'saved';
end;
$$;

grant execute on function public.producer_save_yamato_credit_contract(boolean) to authenticated;
