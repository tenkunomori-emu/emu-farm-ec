-- Send Email Hook の関数(基本設計書の AUTH-021)を確かめる。
-- Supabase Auth が、この関数を呼んで、メールを送らないことは、単体テスト(src/lib/supabase/auth-email.test.ts)で確かめる。
begin;
select plan(6);

select is(
  public.auth_send_email_hook(
    '{"user": {"email": "someone@example.com"}, "email_data": {"email_action_type": "recovery"}}'::jsonb
  ),
  '{}'::jsonb,
  '関数は、何もせずに、成功を返す'
);

select ok(
  has_function_privilege('supabase_auth_admin', 'public.auth_send_email_hook(jsonb)', 'execute'),
  '関数は、Supabase Auth(supabase_auth_admin)から呼べる'
);
select ok(
  has_schema_privilege('supabase_auth_admin', 'public', 'usage'),
  'Supabase Auth(supabase_auth_admin)は、public のスキーマを使える'
);
select ok(
  not has_function_privilege('anon', 'public.auth_send_email_hook(jsonb)', 'execute'),
  '関数は、anon から呼べない'
);
select ok(
  not has_function_privilege('authenticated', 'public.auth_send_email_hook(jsonb)', 'execute'),
  '関数は、authenticated から呼べない'
);
select ok(
  not has_function_privilege('service_role', 'public.auth_send_email_hook(jsonb)', 'execute'),
  '関数は、service_role から呼べない'
);

select * from finish();
rollback;
