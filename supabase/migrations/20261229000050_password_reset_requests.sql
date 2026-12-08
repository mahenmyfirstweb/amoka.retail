-- =====================================================================
-- "Forgot password" without email: the user sends a request from the login screen,
-- an administrator sets a new password in User Master (admin-users function, action set_password).
-- The answer never tells whether the email has an account.
-- =====================================================================

create table if not exists password_reset_requests (
  id          bigint generated always as identity primary key,
  email       text not null,
  user_id     uuid references auth.users(id) on delete cascade,
  note        text,
  app         text,
  status      text not null default 'OPEN' check (status in ('OPEN','DONE','DISMISSED')),
  created_at  timestamptz not null default now(),
  done_at     timestamptz,
  done_by     uuid references profiles(id)
);
create index if not exists password_reset_requests_open_idx on password_reset_requests (status, created_at desc);

alter table password_reset_requests enable row level security;
drop policy if exists "prr_read" on password_reset_requests;
create policy "prr_read" on password_reset_requests for select to authenticated using (can('users'));
drop policy if exists "prr_update" on password_reset_requests;
create policy "prr_update" on password_reset_requests for update to authenticated using (can('users')) with check (can('users'));
grant select, update on password_reset_requests to authenticated;

create or replace function request_password_reset(p_email text, p_note text default null, p_app text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_email text := lower(trim(coalesce(p_email, ''))); v_uid uuid;
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter your login email'; end if;
  -- quiet limits against abuse: 3 per email per day, 100 per hour in total
  if (select count(*) from password_reset_requests where email = v_email and created_at > now() - interval '1 day') >= 3 then return; end if;
  if (select count(*) from password_reset_requests where created_at > now() - interval '1 hour') >= 100 then return; end if;
  select id into v_uid from auth.users where lower(email) = v_email;
  if v_uid is null then return; end if;   -- unknown email: say nothing
  if exists (select 1 from password_reset_requests where user_id = v_uid and status = 'OPEN') then
    update password_reset_requests set note = coalesce(nullif(trim(p_note), ''), note), created_at = now()
     where user_id = v_uid and status = 'OPEN';
    return;
  end if;
  insert into password_reset_requests (email, user_id, note, app)
  values (v_email, v_uid, nullif(left(trim(coalesce(p_note, '')), 300), ''), left(p_app, 20));
end $$;
revoke execute on function request_password_reset(text, text, text) from public;
grant execute on function request_password_reset(text, text, text) to anon, authenticated;
