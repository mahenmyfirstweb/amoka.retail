-- 65: security hardening. Logged-out visitors (the public "anon" key) get no direct access to any table
-- or internal function. Row level security already blocked them; this removes the default grants too.
-- Logged-in users keep their rights (explicit grants below), and the login / forgot-password Edge
-- Function uses the service role, so nothing in the apps changes.
grant execute on function calc_doc, gst_assert_open, india_assert_item, loc_ok, request_password_reset, sg_money_acc to authenticated, service_role;
revoke execute on function calc_doc, gst_assert_open, india_assert_item, loc_ok, sg_money_acc from public, anon;
revoke execute on function request_password_reset from public, anon, authenticated;
grant execute on function request_password_reset to service_role;

revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- Tables / functions created later: no anon access by default either.
do $$ begin
  begin alter default privileges for role supabase_admin in schema public revoke all on tables from anon; exception when others then null; end;
  begin alter default privileges for role postgres in schema public revoke all on tables from anon; exception when others then null; end;
  begin alter default privileges for role supabase_admin in schema public revoke all on sequences from anon; exception when others then null; end;
  begin alter default privileges for role postgres in schema public revoke all on sequences from anon; exception when others then null; end;
end $$;

notify pgrst, 'reload schema';
