-- 届かなかったメールの記録(Issue #235、基本設計書の IF-107)。
-- 届かなかったことは、送るときにメールを送るサービスが宛先を受け付けなかったときと、
-- あとから、届かなかったことの知らせが来たときに分かる。どちらも、届かなかった日時を入れ、送り直さない。

-- 届かなかったことが分かった日時(ENT-023)。送った日時と一緒に入ることがある(送ったあとに、知らせが来るため)。
-- 送らないと決めた知らせは、送っていないため、届かなかった日時は入らない。
alter table public.sent_notifications
  add column undelivered_at timestamptz,
  add constraint sent_notifications_undelivered_check
    check (undelivered_at is null or skipped_at is null);

-- 送り直す知らせを選ぶ条件に、届かなかった知らせを外す条件を足す。
drop index public.sent_notifications_unsent_idx;
create index sent_notifications_unsent_idx
  on public.sent_notifications (created_at)
  where sent_at is null and skipped_at is null and undelivered_at is null;

-- 送り直す知らせを選ぶ(IF-105)。送らないと決めた知らせ、期限を過ぎたリンクのメール(IF-106)、
-- 届かなかった知らせ(IF-107)は、選ばない。
-- create or replace のため、関数の権限(service_role だけが呼べる)は、そのまま残る。
create or replace function public.notification_list_unsent(p_limit integer)
returns setof public.sent_notifications
language sql
stable
security invoker
set search_path = ''
as $$
  select n.*
  from public.sent_notifications n
  left join public.expiring_links l on l.id = n.recipient_link_id
  where n.sent_at is null
    and n.skipped_at is null
    and n.undelivered_at is null
    and (l.id is null or l.expires_at > now())
  order by n.created_at
  limit p_limit;
$$;
