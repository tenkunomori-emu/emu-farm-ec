-- 運賃表のテーブルと関数を消す(Issue #339)。
-- 20261209120000_shipping_table.sql(Issue #335)で作った、管理者が地域を作り、配送方法ごとに送料を入れる形の運賃表は、
-- Issue #337(PR #338)で送料の要件と設計を改め、画面とコードを外したため、どこからも使われていない。
-- 新しい形の運賃表(ENT-010、ENT-011、ENT-035)は、このあとの Issue で作る。
-- 検証のデータベースにある地域と配送方法の記録は、テーブルと一緒に消える。

-- 運賃表の書き込みの関数。
drop function public.product_save_shipping_zone(uuid, uuid, uuid, text, smallint, bigint);
drop function public.product_delete_shipping_zone(uuid, uuid, uuid, bigint);
drop function public.product_replace_shipping_zone_prefectures(uuid, uuid, jsonb, bigint);
drop function public.product_save_shipping_method(uuid, uuid, uuid, text, smallint, bigint);
drop function public.product_delete_shipping_method(uuid, uuid, uuid, bigint);
drop function public.product_replace_shipping_rates(uuid, uuid, uuid, jsonb, bigint);

-- 書き込みの関数だけが使っていた関数。
drop function private.product_lock_shipping_table_admin(uuid, uuid);
drop function private.product_begin_shipping_table_write(uuid, uuid, bigint);
drop function private.product_bump_shipping_table_revision();

-- テーブル。行ごとの決まり、権限、索引、外部キーは、テーブルと一緒に消える。
drop table public.shipping_rates;
drop table public.shipping_zone_prefectures;
drop table public.shipping_methods;
drop table public.shipping_zones;
drop table public.shipping_table_revision;
