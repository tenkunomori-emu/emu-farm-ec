-- Stripe の知らせの入口と、生産者のアカウントの状態(Issue #276)で使う列と関数。
-- Stripe の知らせ(IF-053)と1日1回の突き合わせ(OPS-041)は、生産者の Stripe のアカウントを読み直し(IF-043)、
-- その結果を、この関数で生産者(ENT-005)に書く。Stripe を読むのは「Stripe の窓口」で、書くのは「生産者」である(SYS-046)。
-- 作りの決定は、議事録_2026_1205 の【Stripe の知らせの入口と、生産者のアカウントの状態の作り方】と
-- 【求め、期限、支払いの受け付け、入金の決め方】にある。

-- Stripe の支払いの受け付け(TRN-035、TRN-036)。カード決済が active のときだけ true にする。
-- 役割を付けたときは無効である(「生産者のアカウント」の節)。
alter table public.producers
  add column stripe_payments_enabled boolean not null default false,
  -- 最後に読み直した Stripe の状態。読み直した中身と比べて、変わったときにだけ知らせる(IF-083)。
  -- 生産者の入力を待つ求めがあるか(今の求めと、これから必要になる情報の両方)。
  add column stripe_requirements_due boolean not null default false,
  -- 求めの期限。求めがないとき、期限の時刻がないときは空である。
  add column stripe_requirements_deadline timestamptz,
  -- 入金が有効か。Stripe が処理している間(pending)は、前の値のままにする。
  add column stripe_payouts_enabled boolean not null default false,
  -- 版の番号。読み直した結果は、読む前に読んだ版のままのときにだけ書く。同じ時に動いた処理のうち、
  -- 古い状態を読んだ処理が、新しい状態を上書きしないためである。
  add column stripe_state_version integer not null default 0,
  -- 最後に Stripe を読み直した日時(読もうとして選ばれた日時を含む)。1日1回の突き合わせが、古い順に選ぶ(OPS-031)。
  add column stripe_checked_at timestamptz,
  add constraint producers_stripe_requirements_deadline_check
    check (stripe_requirements_due or stripe_requirements_deadline is null);

-- 送った知らせ(ENT-023)に、Stripe の求めと、受け付けが止まった知らせ(IF-083)を足す。宛先は、生産者である(IF-057)。
alter table public.sent_notifications
  add column recipient_producer_id uuid references public.producers (id),
  drop constraint sent_notifications_kind_check,
  add constraint sent_notifications_kind_check
    check (kind in (
      'registration_confirmation', 'already_registered', 'password_reset', 'member_registration_refused',
      'second_factor_enrollment', 'second_factor_registered', 'second_factor_removed', 'producer_invitation',
      'producer_stripe_requirements'
    )),
  drop constraint sent_notifications_recipient_check,
  add constraint sent_notifications_recipient_check
    check (num_nonnulls(recipient_member_id, recipient_link_id, recipient_admin_id, recipient_producer_id) = 1),
  drop constraint sent_notifications_kind_recipient_check,
  add constraint sent_notifications_kind_recipient_check check (
    (kind in ('registration_confirmation', 'password_reset', 'second_factor_enrollment', 'producer_invitation')
      and recipient_link_id is not null)
    or (kind = 'already_registered' and recipient_member_id is not null)
    or (kind = 'member_registration_refused' and recipient_admin_id is not null)
    or (kind in ('second_factor_registered', 'second_factor_removed')
      and (recipient_member_id is not null or recipient_admin_id is not null))
    or (kind = 'producer_stripe_requirements' and recipient_producer_id is not null)
  );

-- Stripe の求めの知らせ(IF-083)で伝える中身。知らせを記録したときの状態を写して持つ。
-- メールの文面は、送り直しでも同じ中身にする(IF-105。同じ鍵で中身が違うと、メールを送るサービスが受け付けない)。
-- 送るときの生産者の状態から作ると、送り直しの間に状態が変わったとき、中身が変わるためである。
-- データを持つのは「生産者」で、「知らせ」は、送るときに読む(IF-057、SYS-043)。
create table public.producer_stripe_notices (
  notification_id uuid primary key references public.sent_notifications (id),
  producer_id uuid not null references public.producers (id),
  payments_enabled boolean not null,
  requirements_due boolean not null,
  requirements_deadline timestamptz,
  payouts_enabled boolean not null,
  created_at timestamptz not null default now()
);

alter table public.producer_stripe_notices enable row level security;
grant select on public.producer_stripe_notices to service_role;

-- Stripe から読み直した生産者のアカウントの状態を書き、知らせるときは、同じ書き込みで知らせを記録する(IF-044、IF-105)。
-- 引数:
--   p_expected_version: Stripe を読む前に読んだ版の番号。
--   p_payments_enabled: カード決済が active か。
--   p_requirements_due: 生産者の入力を待つ求めがあるか。
--   p_notification_id: 知らせるときに使う、知らせの id。
--   p_deadline: 求めの期限。期限の時刻がないときは null にする。求めがないときは、渡しても記録しない。
--   p_payouts_enabled: 入金が active か。Stripe が処理している間(pending)は null にし、前の値のままにする。
-- 空にできる2つは、既定値を null にして最後に置く(データベースの型で、省略できる引数になるため)。
-- 返す値:
--   notified: 書き、知らせと、知らせで伝える中身を記録した。呼んだ処理が、この id で知らせを送る。
--   synced: 書いた。知らせない。
--   conflict: 版の番号が変わっていた。何も書かない。呼んだ処理が、記録と Stripe を読み直して、やり直す。
--   not_found: 生産者がないか、Stripe のアカウントの ID がない。
-- 知らせるのは、次のどれかのときで、2つ以上に当たっても1通にする。
--   求めが、ない状態からある状態に変わった。
--   求めがあり、期限が新しく付いたか、早まった(遅くなったとき、なくなったときは、記録だけを書く)。
--   入金が、有効から止まった状態に変わった。
--   支払いの受け付けが、有効から無効に変わった(TRN-036)。
-- 生産者の役割が外れた生産者にも知らせる(ADR-0012 の「影響とリスク」)。
-- 読み直すたびに版を上げる。値が変わらないときに上げないと、その間に古い状態を読んだ処理が、新しい状態を上書きできるためである。
-- 生産者の表、送った知らせの表、知らせで伝える中身の表に書くため、定義した者(postgres)の権限で動かす。
create function public.producer_sync_stripe_account(
  p_producer_id uuid,
  p_expected_version integer,
  p_payments_enabled boolean,
  p_requirements_due boolean,
  p_notification_id uuid,
  p_deadline timestamptz default null,
  p_payouts_enabled boolean default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.producers;
  v_deadline timestamptz := case when p_requirements_due then p_deadline end;
  v_payouts boolean;
  v_notify boolean;
begin
  if p_expected_version is null or p_payments_enabled is null or p_requirements_due is null
     or p_notification_id is null then
    raise exception '版の番号、支払いの受け付け、求めがあるか、知らせの id は、空にできません';
  end if;

  select * into v_old
  from public.producers
  where id = p_producer_id
  for no key update;

  if not found or v_old.stripe_account_id is null then
    return 'not_found';
  end if;

  if v_old.stripe_state_version <> p_expected_version then
    return 'conflict';
  end if;

  v_payouts := coalesce(p_payouts_enabled, v_old.stripe_payouts_enabled);
  v_notify :=
    (p_requirements_due and not v_old.stripe_requirements_due)
    or (p_requirements_due and v_deadline is not null
        and (v_old.stripe_requirements_deadline is null or v_deadline < v_old.stripe_requirements_deadline))
    or (v_old.stripe_payouts_enabled and not v_payouts)
    or (v_old.stripe_payments_enabled and not p_payments_enabled);

  update public.producers
  set stripe_payments_enabled = p_payments_enabled,
      stripe_requirements_due = p_requirements_due,
      stripe_requirements_deadline = v_deadline,
      stripe_payouts_enabled = v_payouts,
      stripe_state_version = v_old.stripe_state_version + 1,
      stripe_checked_at = now()
  where id = p_producer_id;

  if v_notify then
    insert into public.sent_notifications (id, kind, recipient_producer_id)
    values (p_notification_id, 'producer_stripe_requirements', p_producer_id);
    insert into public.producer_stripe_notices (
      notification_id, producer_id, payments_enabled, requirements_due, requirements_deadline, payouts_enabled
    )
    values (p_notification_id, p_producer_id, p_payments_enabled, p_requirements_due, v_deadline, v_payouts);
    return 'notified';
  end if;
  return 'synced';
end;
$$;

grant execute on function public.producer_sync_stripe_account(uuid, integer, boolean, boolean, uuid, timestamptz, boolean)
  to service_role;

-- 1日1回の突き合わせ(OPS-041、IF-047)で読み直す生産者を、上限の数まで選び、選んだ日時を入れて返す(OPS-031)。
-- 対象は、生産者の役割があり、Stripe のアカウントがある生産者である。
-- 一度も読み直していない生産者を先に、次に読み直した日時の古い順に選ぶ。読めない生産者が残っても、
-- ほかの生産者が後回しにならないよう、選んだときに日時を入れる。5分以内に読み直した生産者(選ばれた生産者と、
-- Stripe の知らせで読み直した生産者)は選ばない。同じ処理が重なって動いても、同じ生産者を二重に扱わないためである(OPS-032)。
-- 選ぶ部分は、1回だけ評価されるよう WITH … AS MATERIALIZED に置く(Issue #274 と同じ形)。
-- 生産者の表に書くため、定義した者(postgres)の権限で動かす。
create function public.producer_claim_stripe_account_checks(p_limit integer)
returns setof uuid
language sql
security definer
set search_path = ''
as $$
  with c as materialized (
    select id
    from public.producers
    where stripe_account_id is not null
      and removed_at is null
      and (stripe_checked_at is null or stripe_checked_at < now() - interval '5 minutes')
    order by stripe_checked_at nulls first, created_at, id
    limit p_limit
    for no key update skip locked
  )
  update public.producers p
  set stripe_checked_at = now()
  from c
  where p.id = c.id
  returning p.id;
$$;

grant execute on function public.producer_claim_stripe_account_checks(integer) to service_role;
