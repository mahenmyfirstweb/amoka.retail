-- =====================================================================
-- amoka.retail ERP & POS  |  29 - Direct e-way bill generation (Masters India GSP API)
--   ewb_settings : connection (GSTIN, Masters India login / API key, token) — readable ONLY by the
--                  server function "ewaybill" (service role). The apps never see the password.
--   ewb_log      : every request / response, for checking problems.
--   export_invoices: e-way bill status, PDF link, cancel date.
-- Run once in Supabase SQL Editor (after 28). Then deploy the Edge Function supabase/functions/ewaybill.
-- =====================================================================

create table if not exists ewb_settings (
  id             int primary key default 1 check (id = 1),
  enabled        boolean not null default false,
  provider       text not null default 'MASTERS_INDIA',
  environment    text not null default 'sandbox' check (environment in ('sandbox','production')),
  api_url        text not null default 'https://sandb-api.mastersindia.co',
  gstin          text,
  auth_mode      text not null default 'password' check (auth_mode in ('password','api_key')),
  username       text,
  password       text,
  api_key        text,
  token          text,
  token_expires  timestamptz,
  connected      boolean not null default false,
  last_error     text,
  checked_at     timestamptz,
  updated_at     timestamptz not null default now()
);
alter table ewb_settings enable row level security;          -- no policies: apps cannot read it
revoke all on ewb_settings from anon, authenticated;

create table if not exists ewb_log (
  id          bigint generated always as identity primary key,
  invoice_id  bigint references export_invoices(id) on delete set null,
  action      text not null,          -- TEST | GENERATE | CANCEL | UPDATE_VEHICLE
  ok          boolean not null,
  message     text,
  request     jsonb,
  response    jsonb,
  user_id     uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
alter table ewb_log enable row level security;
drop policy if exists "ewb_log_read" on ewb_log;
create policy "ewb_log_read" on ewb_log for select to authenticated using (can('export_invoice'));
grant select on ewb_log to authenticated;

alter table export_invoices
  add column if not exists ewb_status       text,          -- ACTIVE | CANCELLED
  add column if not exists ewb_pdf_url      text,
  add column if not exists ewb_cancelled_at timestamptz;

notify pgrst, 'reload schema';
