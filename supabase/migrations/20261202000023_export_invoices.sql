-- =====================================================================
-- amoka.retail ERP & POS  |  23 - Export Commercial Invoice & Packing List
--  Prepared by the exporter team (EXPORTER role) in the web portal; admin / manager can see and edit.
--  One row per invoice; goods lines are kept in a jsonb array:
--   [{description, brand, boxes, net_kg, gross_kg, price, basis: 'KG'|'BOX'|'PCS', pcs}]
-- Run once in Supabase SQL Editor.
-- =====================================================================

create table if not exists export_invoices (
  id                 bigint generated always as identity primary key,
  invoice_no         text not null unique,
  invoice_date       date not null default current_date,
  status             text not null default 'DRAFT' check (status in ('DRAFT','FINAL')),
  -- exporter
  exporter_name      text,
  exporter_address   text,
  gst_no             text,
  fssai_no           text,
  ie_code            text,
  lut_no             text,
  other_ref          text,
  -- consignee / buyer
  consignee_name     text,
  consignee_address  text,
  consignee_phone    text,
  buyer              text,
  -- shipment
  country_origin     text default 'INDIA',
  pre_carriage       text,
  place_of_receipt   text,
  port_of_loading    text,
  port_of_discharge  text,
  final_destination  text,
  terms              text,
  currency           text not null default 'INR',
  marks              text,
  first_box          int not null default 1 check (first_box >= 0),
  declaration        text,
  signatory          text,
  -- goods + totals (totals are kept for the list screen)
  lines              jsonb not null default '[]'::jsonb,
  total_boxes        numeric(14,3) not null default 0,
  net_weight         numeric(14,3) not null default 0,
  gross_weight       numeric(14,3) not null default 0,
  total_amount       numeric(16,2) not null default 0,
  created_by         uuid references profiles(id) default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists export_invoices_date_idx on export_invoices (invoice_date desc);

insert into role_permissions (area, role) values
  ('export_invoice', 'EXPORTER'), ('export_invoice', 'ADMIN'), ('export_invoice', 'MANAGER')
on conflict do nothing;

alter table export_invoices enable row level security;
drop policy if exists "export_invoice_read" on export_invoices;
drop policy if exists "export_invoice_insert" on export_invoices;
drop policy if exists "export_invoice_update" on export_invoices;
drop policy if exists "export_invoice_delete" on export_invoices;
create policy "export_invoice_read" on export_invoices for select to authenticated using (can('export_invoice'));
create policy "export_invoice_insert" on export_invoices for insert to authenticated with check (can('export_invoice'));
create policy "export_invoice_update" on export_invoices for update to authenticated using (can('export_invoice')) with check (can('export_invoice'));
create policy "export_invoice_delete" on export_invoices for delete to authenticated using (can('export_invoice') and status = 'DRAFT');
grant select, insert, update, delete on export_invoices to authenticated;
