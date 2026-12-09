-- =====================================================================
-- Shipping Instruction (draft bill of lading) — sent to the shipping line after the
-- export vessel sails from India. Filled from the export invoice; vessel / voyage,
-- container no, seal no, net and gross weight are typed in.
-- =====================================================================

insert into doc_sequences (key, prefix) values ('SHIP_INS', 'SHI') on conflict (key) do nothing;

create table if not exists shipping_instructions (
  id                 bigint generated always as identity primary key,
  doc_no             text not null unique,
  si_date            date not null default current_date,
  export_invoice_id  bigint references export_invoices(id) on delete set null,
  invoice_no         text,
  shipper            text,
  consignee          text,
  notify_party       text,
  bl_no              text,
  place_of_receipt   text,
  place_of_delivery  text,
  vessel_voyage      text,
  port_of_loading    text,
  port_of_discharge  text,
  final_destination  text,
  marks              text,           -- empty = container no / seal no from the container list
  description        text,           -- packages & description of goods
  measurement        text default 'CBM',
  movement           text default 'FCL / FCL',
  freight            text default 'FREIGHT PREPAID',
  package_kind       text default 'BOX',
  containers         jsonb not null default '[]'::jsonb,   -- [{container_no, size, seal_no, packages, gross_kg, net_kg}]
  notes              text,
  created_by         uuid references profiles(id) default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists shipping_instructions_date_idx on shipping_instructions (si_date desc);

alter table shipping_instructions enable row level security;
drop policy if exists "si_read" on shipping_instructions;
create policy "si_read" on shipping_instructions for select to authenticated using (can('export_invoice'));
drop policy if exists "si_insert" on shipping_instructions;
create policy "si_insert" on shipping_instructions for insert to authenticated with check (can('export_invoice'));
drop policy if exists "si_update" on shipping_instructions;
create policy "si_update" on shipping_instructions for update to authenticated using (can('export_invoice')) with check (can('export_invoice'));
drop policy if exists "si_delete" on shipping_instructions;
create policy "si_delete" on shipping_instructions for delete to authenticated using (can('export_invoice'));
grant select, insert, update, delete on shipping_instructions to authenticated;

-- Number on insert (SHI-000001 …) and keep updated_at.
create or replace function trg_shipping_instruction() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(new.doc_no, '') = '' then new.doc_no := next_doc_no('SHIP_INS'); end if;
  else
    new.doc_no := old.doc_no;
    new.updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists shipping_instruction_biu on shipping_instructions;
create trigger shipping_instruction_biu before insert or update on shipping_instructions
  for each row execute function trg_shipping_instruction();
revoke execute on function trg_shipping_instruction() from public, anon, authenticated;
