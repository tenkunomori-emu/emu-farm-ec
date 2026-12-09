-- 生産者の公開の情報から、使わなくなった列を消す(Issue #329)。
-- 住所を1つで持つ列(address)と、引渡時期の列(delivery_days)は、Issue #328(20261209060000_producer_profile_address.sql)で
-- 使わなくなった。表記の決まり(producer_profiles_legal_notice_check)と、表記を保存する関数(producer_save_legal_notice)は、
-- すでにこの2つの列を見ていない。列の決まり(CHECK 制約)は、列と一緒に消える。
-- どちらの列にも、検証と本番で値は入っていない(2026-12-09 に確かめた)。
alter table public.producer_profiles
  drop column address,
  drop column delivery_days;
