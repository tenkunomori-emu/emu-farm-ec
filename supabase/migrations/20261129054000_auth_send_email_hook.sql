-- Supabase Auth に、メールを送らせない(基本設計書の AUTH-003、AUTH-021)。
-- Supabase Auth は、メールを送るときに、自分で送る代わりに、Send Email Hook に設定した関数を呼ぶ
-- (supabase/config.toml の [auth.hook.send_email]。Supabase の公式ページ「Send Email Hook」)。
-- この関数は、何もせずに成功を返すため、メールは送られない。認証のメールは、サイトの「知らせ」だけが送る。
-- サイトは、Supabase Auth がメールを送る操作を使わない。この関数が呼ばれるのは、鍵を持つだれかが、
-- サイトを通さずに Supabase Auth を呼んだときである(AUTH-005)。
create function public.auth_send_email_hook(event jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select '{}'::jsonb;
$$;

-- 呼ぶのは、Supabase Auth(supabase_auth_admin)だけである(Supabase の公式ページ「Auth Hooks」)。
-- データ API のロール(anon、authenticated、service_role)には、権限を付けない。
grant usage on schema public to supabase_auth_admin;
grant execute on function public.auth_send_email_hook(jsonb) to supabase_auth_admin;
