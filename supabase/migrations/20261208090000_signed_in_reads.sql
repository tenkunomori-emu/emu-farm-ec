-- ログインしている人の求めで、その人のログインの状態で読むもの(Issue #324)。
-- 生産者の画面の側は、生産者の表を、行ごとの決まりを通り抜ける管理用の鍵で読んでいた。基本設計書の AUTH-040 のとおり、
-- その人のログインの状態で読み、データベースの行ごとの決まりで、自分の行だけに限る(AUTH-039、NFR-011)。
-- 2段階認証の確認(SCR-025)の表示に使う、確認済みの手段の数も、同じくその人のログインの状態で読む。

-- 今のログインの状態の会員が、役割が外れていない生産者なら、その生産者の id を返す。そうでないときは null を返す。
-- 会員の id は、account_current_member_id で決める。ログインの状態が記録にあり、2段階目を終え(生産者は2段階認証が要る。AUTH-013)、
-- 退会していない会員のときだけ、値が返る(AUTH-030、AUTH-040)。
-- 役割が外れた生産者には返さない。役割が外れた生産者はログインできないと決めているためである(TRN-045)。
-- 生産者の表の行ごとの決まりと、生産者の側の読み書き(商品、注文、返金、入金)の行ごとの決まりで使う。
-- 生産者の表を読むため、定義した者(postgres)の権限で動かす。
create function public.producer_current_producer_id()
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

grant execute on function public.producer_current_producer_id() to authenticated;

-- 生産者(ENT-005)は、その生産者が自分の行を読める(「読み書きできる範囲」の「生産者と商品」)。
-- 生産者が変えられる項目(生産者のページの情報、特定商取引法に基づく表記、発送元の都道府県)は、まだない。
-- 変える操作を作るときに、データベースの関数で書く。アプリケーション手数料の率(オーナーだけ。FR-015)、Stripe のアカウントの ID、
-- 役割が外れた日時を、生産者が書き換えられないよう、表への書き込みの権限は出さない。
-- 管理者は、生産者の一覧と詳細の関数(producer_list_producers、producer_get_detail)で読む。
-- 公開する項目(生産者のページ、特定商取引法に基づく表記)を、だれでも読めるようにするときも、この表の行ごとの決まりは広げない。
-- 行ごとの決まりは列を分けられず、広げると、アプリケーション手数料の率や Stripe のアカウントの ID まで読めるためである。
grant select on public.producers to authenticated;

create policy producers_select_own on public.producers
  for select
  to authenticated
  using (id = (select public.producer_current_producer_id()));

-- 今のログインの状態の人の、確認済みの2段階認証の手段の数を返す(FR-236)。未確認の手段は数えない。
-- 2段階認証の確認(SCR-025)で、手段を登録するためのリンクから登録する人かを示すために使う(AUTH-023)。
-- ログインの状態が記録にないとき、1時間を過ぎたログインの途中、退会した会員、外したスタッフには、null を返す
-- (account_current_login_status と同じ条件。AUTH-040)。
-- Supabase の認証の手段の表(auth.mfa_factors)を読むため、定義した者(postgres)の権限で動かす。
create function public.account_current_verified_factor_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select (
    select count(*)::integer
    from auth.mfa_factors f
    where f.user_id = auth.uid()
      and f.status::text = 'verified'
  )
  where (public.account_current_login_status()).status is not null;
$$;

grant execute on function public.account_current_verified_factor_count() to authenticated;
