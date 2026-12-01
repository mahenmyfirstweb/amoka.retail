-- =====================================================================
-- amoka.retail ERP & POS  |  24 - Export invoice: saved exporters / consignees / shipment details,
--   running invoice numbers (prefix per exporter) and currency conversion (exchange rate).
-- Run once in Supabase SQL Editor (after 23).
-- =====================================================================

-- Prices on the invoice are typed in INR; for another currency they are divided by exchange_rate
-- (= INR for 1 unit of the invoice currency, e.g. 1 SGD = 64.50 INR).
alter table export_invoices add column if not exists exchange_rate numeric(14,6) not null default 1;
alter table export_invoices drop constraint if exists export_invoices_rate_check;
alter table export_invoices add constraint export_invoices_rate_check check (exchange_rate > 0);
alter table export_invoices add column if not exists invoice_prefix text;

-- Saved details, picked from a list on the invoice. Stored automatically whenever an invoice is saved.
create table if not exists export_masters (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('EXPORTER','CONSIGNEE','SHIPMENT')),
  name        text not null,
  data        jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now(),
  unique (kind, name)
);

alter table export_masters enable row level security;
drop policy if exists "export_masters_all" on export_masters;
create policy "export_masters_all" on export_masters for all to authenticated
  using (can('export_invoice')) with check (can('export_invoice'));
grant select, insert, update, delete on export_masters to authenticated;
