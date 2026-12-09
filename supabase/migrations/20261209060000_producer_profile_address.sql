-- 生産者の公開の情報の直し(Issue #328)。検証の環境での人の確かめ(Issue #326)で分かった、次の2つを直す(議事録_2026_1209)。
-- (1) 特定商取引法に基づく表記の住所を、郵便番号、都道府県、市区町村と番地、建物名に分けて持つ(送り先の住所(ENT-002)と同じ形)。
-- (2) 引渡時期を、表記から外す。引渡時期は、商品ごとに持つ(FR-280。商品の表を作るマイグレーションで足す)。
-- 使わなくなる列(address、delivery_days)は、ここでは消さない。列の削除は、使わなくするコードの変更と別の PR に分けるためである
-- (開発の進め方(CONTRIBUTING.md)の「マイグレーションの適用」。Issue #329)。どちらの列にも、検証と本番で値は入っていない。

alter table public.producer_profiles
  -- 数字7桁。ハイフンは、Next.js のアプリが外してから渡す。
  add column postal_code text
    constraint producer_profiles_postal_code_check check (postal_code ~ '^[0-9]{7}$'),
  -- JIS X 0401 の都道府県の番号。
  add column prefecture_code smallint
    constraint producer_profiles_prefecture_code_check check (prefecture_code between 1 and 47),
  -- 市区町村と番地。
  add column address_line text
    constraint producer_profiles_address_line_check
      check (btrim(address_line) = address_line and char_length(address_line) between 1 and 100),
  -- 建物名など。ないときは空(null)。
  add column building text
    constraint producer_profiles_building_check
      check (btrim(building) = building and char_length(building) between 1 and 100);

-- 表記は、まだ入れていない(すべて空)か、必要な項目がすべて入っているかのどちらかにする(FR-012)。
-- 代表者または責任者の氏名は、法人のときだけ入れ、個人のときは空にする。建物名は、入れなくてよい。
alter table public.producer_profiles
  drop constraint producer_profiles_legal_notice_check,
  add constraint producer_profiles_legal_notice_check check (
    (
      seller_type is null and seller_name is null and representative_name is null
      and postal_code is null and prefecture_code is null and address_line is null and building is null
      and phone is null
    )
    or (
      seller_type is not null and seller_name is not null
      and postal_code is not null and prefecture_code is not null and address_line is not null
      and phone is not null
      and (seller_type = 'corporation') = (representative_name is not null)
    )
  );

-- 特定商取引法に基づく表記を保存する(FR-012)。住所を分けて受け取り、引渡時期は受け取らない形に、作り直す。
-- 今のログインの状態が、役割が外れていない生産者のものであることを確かめ、その生産者の行だけを書く(AUTH-039、AUTH-040)。
-- 氏名(名称)、郵便番号、都道府県、市区町村と番地、電話番号のどれかが空のときと、法人で代表者または責任者の氏名が空のときは、
-- 保存しない。個人のときは、代表者または責任者の氏名を空にして保存する。建物名は、渡さないと空にする。
-- 返す値: saved(保存した)、invalid(入力が決まりに合わない)、not_producer(ログインを終えた、役割が外れていない生産者でない)。
-- 表への書き込みの権限がないため、定義した者(postgres)の権限で動かす。
drop function public.producer_save_legal_notice(text, text, text, text, smallint, text);

create function public.producer_save_legal_notice(
  p_seller_type text,
  p_seller_name text,
  p_postal_code text,
  p_prefecture_code smallint,
  p_address_line text,
  p_phone text,
  -- 法人のときの、代表者または通信販売の業務の責任者の氏名。個人のときは渡さない。
  p_representative_name text default null,
  -- 建物名など。ないときは渡さない。
  p_building text default null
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
        postal_code = p_postal_code,
        prefecture_code = p_prefecture_code,
        address_line = p_address_line,
        building = p_building,
        phone = p_phone,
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

grant execute on function public.producer_save_legal_notice(text, text, text, smallint, text, text, text, text) to authenticated;
