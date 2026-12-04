-- =====================================================================
-- amoka.retail ERP & POS  |  33 - India Accounts (GST, Tamil Nadu) + Finance / Operations roles
--   Roles   : FINANCE (accounts & GST), OPERATIONS (product / sticker & cover inventory). EXPORTER keeps export documents.
--   Areas   : india_accounts, india_stock (product inventory), india_packing (stickers & covers), gst_lock
--   Masters : india_suppliers / india_customers (GSTIN, state), gst_settings (GSTIN, LUT, bank)
--   Sales   : india_sales (domestic GST tax invoice, B2B / B2C) -> releases stock FIFO
--   Exports : shipping bill no / date / port code / export type on export_invoices (GSTR-1 table 6A, refund)
--   Money   : bank / cash accounts, payments & receipts (FIRC / e-BRC), expenses with GST (ITC)
--   Returns : GSTR-2B upload store, monthly period lock after filing
-- Run once in Supabase SQL Editor (after 30-32).
-- =====================================================================

-- ---------------------------------------------------------------- roles & permissions
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check
  check (role in ('ADMIN','ACCOUNTS','MANAGER','CASHIER','SALESMAN','STOREKEEPER','EXPORTER','FINANCE','OPERATIONS'));

insert into role_permissions (area, role) values
  ('web_portal', 'FINANCE'), ('web_portal', 'OPERATIONS'),
  ('india_accounts', 'ADMIN'), ('india_accounts', 'FINANCE'),
  ('gst_lock', 'ADMIN'), ('gst_lock', 'FINANCE'),
  ('india_stock', 'OPERATIONS'),
  ('india_packing', 'ADMIN'), ('india_packing', 'MANAGER'), ('india_packing', 'OPERATIONS')
on conflict do nothing;
-- Product / sticker & cover inventory: Operations team (admin can tick other roles in Security -> Roles).
delete from role_permissions where role = 'EXPORTER' and area = 'india_stock';

-- Exporter / Finance / Operations are not "active users" of the Singapore shop system.
create or replace function is_active_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and is_active and role not in ('EXPORTER','FINANCE','OPERATIONS'))
$$;
do $$
declare t text;
begin
  foreach t in array array['products','categories','uoms','brands','locations','settings','role_permissions'] loop
    execute format('drop policy if exists "exporter_read" on %I', t);
    execute format('create policy "exporter_read" on %I for select to authenticated using (app_role() in (''EXPORTER'',''FINANCE'',''OPERATIONS''))', t);
  end loop;
end $$;

create or replace function india_can_read() returns boolean
language sql stable security definer set search_path = public as $$
  select can('india_stock') or can('india_packing') or can('india_accounts')
$$;
/** Inventory permission for one item: stickers & covers need india_packing, products need india_stock. */
create or replace function india_assert_item(p_item bigint) returns void
language plpgsql stable security definer set search_path = public as $$
declare c text;
begin
  select category into c from india_items where id = p_item;
  if c is null then raise exception 'Select the item on every line'; end if;
  if c in ('STICKER','COVER') then
    if not can('india_packing') then raise exception 'You do not have permission for sticker & cover stock' using errcode = '42501'; end if;
  elsif not can('india_stock') then
    raise exception 'You do not have permission for product stock' using errcode = '42501';
  end if;
end $$;

-- Read access: inventory teams + finance (registers); products also for export documents.
do $$
declare t text;
begin
  foreach t in array array['india_purchases','india_batches','india_releases','india_release_lines','india_release_alloc'] loop
    execute format('drop policy if exists "india_read" on %I', t);
    execute format('create policy "india_read" on %I for select to authenticated using (india_can_read())', t);
  end loop;
end $$;
drop policy if exists "india_read" on india_items;
create policy "india_read" on india_items for select to authenticated using (india_can_read() or can('export_invoice'));
drop policy if exists "india_items_insert" on india_items;
drop policy if exists "india_items_update" on india_items;
create policy "india_items_insert" on india_items for insert to authenticated
  with check (case when category in ('STICKER','COVER') then can('india_packing') else can('india_stock') end);
create policy "india_items_update" on india_items for update to authenticated
  using (can('india_stock') or can('india_packing') or can('export_invoice') or can('india_accounts'))
  with check (case when category in ('STICKER','COVER') then can('india_packing') else can('india_stock') or can('export_invoice') or can('india_accounts') end);

drop policy if exists "india items: upload" on storage.objects;
create policy "india items: upload" on storage.objects for insert to authenticated with check (bucket_id = 'india-items' and (public.can('india_stock') or public.can('india_packing')));
drop policy if exists "india items: update" on storage.objects;
create policy "india items: update" on storage.objects for update to authenticated using (bucket_id = 'india-items' and (public.can('india_stock') or public.can('india_packing')));
drop policy if exists "india items: delete" on storage.objects;
create policy "india items: delete" on storage.objects for delete to authenticated using (bucket_id = 'india-items' and (public.can('india_stock') or public.can('india_packing')));

drop policy if exists "export_invoice_read" on export_invoices;
create policy "export_invoice_read" on export_invoices for select to authenticated using (can('export_invoice') or can('india_accounts'));

-- ---------------------------------------------------------------- settings, parties, periods
create table if not exists gst_settings (
  id           int primary key default 1 check (id = 1),
  legal_name   text, trade_name text, gstin text, state text not null default '33-Tamil Nadu',
  address      text, phone text, email text,
  lut_arn      text, lut_from date, lut_to date,
  filing       text not null default 'MONTHLY' check (filing in ('MONTHLY','QRMP')),
  einvoice     boolean not null default false,
  bank_name    text, bank_account text, bank_ifsc text, bank_branch text,
  sale_prefix  text not null default 'TI',
  updated_at   timestamptz not null default now()
);
insert into gst_settings (id, legal_name, trade_name, gstin)
select 1, coalesce((select exporter_name from export_invoices order by id desc limit 1), 'STAR LUCENTS'),
          coalesce((select exporter_name from export_invoices order by id desc limit 1), 'STAR LUCENTS'),
          (select gst_no from export_invoices where gst_no is not null order by id desc limit 1)
on conflict (id) do nothing;

create table if not exists india_suppliers (
  id bigint generated always as identity primary key,
  code text not null unique, name text not null, gstin text, state text not null default '33-Tamil Nadu',
  address text, phone text, email text, is_active boolean not null default true, created_at timestamptz not null default now()
);
create table if not exists india_customers (
  id bigint generated always as identity primary key,
  code text not null unique, name text not null, gstin text, state text not null default '33-Tamil Nadu',
  address text, phone text, email text, is_active boolean not null default true, created_at timestamptz not null default now()
);
create table if not exists gst_periods (
  period      text primary key,              -- YYYY-MM
  gstr1_filed date, gstr3b_filed date, gstr1_arn text, gstr3b_arn text,
  locked      boolean not null default false,
  notes       text,
  locked_by   uuid references profiles(id), locked_at timestamptz
);
create or replace function gst_period_locked(d date) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select locked from gst_periods where period = to_char(d, 'YYYY-MM')), false)
$$;
create or replace function gst_assert_open(d date) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if d is not null and gst_period_locked(d) then
    raise exception 'GST period % is locked (return filed). Ask Finance to unlock it first.', to_char(d, 'MM/YYYY');
  end if;
end $$;

-- ---------------------------------------------------------------- inward (purchase) with supplier GSTIN
alter table india_purchases add column if not exists supplier_id bigint references india_suppliers(id);
alter table india_purchases add column if not exists bill_date date;
alter table india_purchases add column if not exists itc_eligible boolean not null default true;

/**
 * p: {purchase_date, bill_date?, supplier_id?, supplier, bill_no, notes, itc_eligible?,
 *     lines:[{item_id, qty, rate? | value?, cgst_rate?, sgst_rate?, igst_rate?  (or old gst_rate)}]}
 */
create or replace function india_save_purchase(p jsonb) returns india_purchases
language plpgsql security definer set search_path = public as $$
declare
  v india_purchases%rowtype; l jsonb; i int := 0; v_qty numeric; v_rate numeric; v_val numeric;
  v_c numeric; v_s numeric; v_g numeric; v_ca numeric; v_sa numeric; v_ga numeric; v_item bigint; v_split boolean;
  v_sup india_suppliers%rowtype; v_bill date;
begin
  if not (can('india_stock') or can('india_packing')) then raise exception 'You do not have permission for inward' using errcode = '42501'; end if;
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one item'; end if;
  v_bill := coalesce(nullif(p->>'bill_date','')::date, nullif(p->>'purchase_date','')::date, current_date);
  perform gst_assert_open(v_bill);
  if nullif(p->>'supplier_id','') is not null then select * into v_sup from india_suppliers where id = (p->>'supplier_id')::bigint; end if;
  insert into india_purchases (doc_no, purchase_date, bill_date, supplier_id, supplier, bill_no, notes, itc_eligible)
  values (next_doc_no('IND_PUR'), coalesce(nullif(p->>'purchase_date','')::date, current_date), v_bill, v_sup.id,
          coalesce(v_sup.name, nullif(trim(p->>'supplier'), '')), nullif(trim(p->>'bill_no'), ''), nullif(trim(p->>'notes'), ''),
          coalesce((p->>'itc_eligible')::boolean, true))
  returning * into v;
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_qty := coalesce((l->>'qty')::numeric, 0);
    continue when v_qty <= 0;
    v_item := (l->>'item_id')::bigint;
    perform india_assert_item(v_item);
    i := i + 1;
    if nullif(l->>'rate', '') is null and nullif(l->>'value', '') is not null then
      v_val := round((l->>'value')::numeric, 2);
      v_rate := round(v_val / v_qty, 4);
    else
      v_rate := round(coalesce(nullif(l->>'rate', '')::numeric, 0), 4);
      v_val := round(v_qty * v_rate, 2);
    end if;
    v_split := l ? 'cgst_rate' or l ? 'sgst_rate' or l ? 'igst_rate';
    if v_split then
      v_c := coalesce(nullif(l->>'cgst_rate', '')::numeric, 0);
      v_s := coalesce(nullif(l->>'sgst_rate', '')::numeric, 0);
      v_g := coalesce(nullif(l->>'igst_rate', '')::numeric, 0);
    else
      v_c := coalesce(nullif(l->>'gst_rate', '')::numeric, 0) / 2; v_s := v_c; v_g := 0;
    end if;
    v_ca := round(v_val * v_c / 100, 2); v_sa := round(v_val * v_s / 100, 2); v_ga := round(v_val * v_g / 100, 2);
    insert into india_batches (purchase_id, line_no, item_id, qty, rate, value, gst_rate, gst_amount, total, remaining_qty,
                               cgst_rate, sgst_rate, igst_rate, cgst_amount, sgst_amount, igst_amount)
    values (v.id, i, v_item, v_qty, v_rate, v_val, v_c + v_s + v_g, v_ca + v_sa + v_ga, v_val + v_ca + v_sa + v_ga, v_qty,
            v_c, v_s, v_g, v_ca, v_sa, v_ga);
    if v_rate > 0 and v_split then
      update india_items set purchase_price = v_rate, purchase_cgst = v_c, purchase_sgst = v_s, purchase_igst = v_g, gst_rate = v_c + v_s + v_g where id = v_item;
    elsif v_rate > 0 then
      update india_items set purchase_price = v_rate where id = v_item;
    end if;
  end loop;
  if i = 0 then raise exception 'Enter a quantity for at least one item'; end if;
  update india_purchases set
    value       = (select coalesce(sum(value), 0) from india_batches where purchase_id = v.id),
    cgst_amount = (select coalesce(sum(cgst_amount), 0) from india_batches where purchase_id = v.id),
    sgst_amount = (select coalesce(sum(sgst_amount), 0) from india_batches where purchase_id = v.id),
    igst_amount = (select coalesce(sum(igst_amount), 0) from india_batches where purchase_id = v.id),
    gst_amount  = (select coalesce(sum(gst_amount), 0) from india_batches where purchase_id = v.id),
    total       = (select coalesce(sum(total), 0) from india_batches where purchase_id = v.id)
  where id = v.id returning * into v;
  return v;
end $$;

create or replace function india_delete_purchase(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v india_purchases%rowtype; b record;
begin
  select * into v from india_purchases where id = p_id;
  if not found then return; end if;
  perform gst_assert_open(coalesce(v.bill_date, v.purchase_date));
  for b in select item_id from india_batches where purchase_id = p_id loop perform india_assert_item(b.item_id); end loop;
  if exists (select 1 from india_batches bb join india_release_alloc a on a.batch_id = bb.id where bb.purchase_id = p_id) then
    raise exception 'Stock from this purchase has already been released. Delete those releases first.';
  end if;
  delete from india_purchases where id = p_id;
end $$;

-- ---------------------------------------------------------------- outward (FIFO) — internal + permission wrappers
create or replace function india_release_internal(p jsonb) returns india_releases
language plpgsql security definer set search_path = public as $$
declare
  v india_releases%rowtype; l jsonb; i int := 0; v_line bigint; v_need numeric; v_take numeric; v_avail numeric; v_val numeric;
  b record; it india_items%rowtype; v_date date := coalesce(nullif(p->>'release_date','')::date, current_date);
begin
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one item'; end if;
  insert into india_releases (doc_no, release_date, notes) values (next_doc_no('IND_REL'), v_date, nullif(trim(p->>'notes'), '')) returning * into v;
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_need := coalesce((l->>'qty')::numeric, 0);
    continue when v_need <= 0;
    select * into it from india_items where id = (l->>'item_id')::bigint;
    if not found then raise exception 'Select the item on every line'; end if;
    select coalesce(sum(remaining_qty), 0) into v_avail
      from india_batches bb join india_purchases pp on pp.id = bb.purchase_id where bb.item_id = it.id and pp.purchase_date <= v_date;
    if v_avail + 0.0005 < v_need then
      raise exception '% — only % % available on % (asked %)', it.name, rtrim(rtrim(round(v_avail, 3)::text, '0'), '.'), it.unit,
        to_char(v_date, 'DD/MM/YYYY'), rtrim(rtrim(round(v_need, 3)::text, '0'), '.');
    end if;
    i := i + 1;
    insert into india_release_lines (release_id, line_no, item_id, qty, remarks) values (v.id, i, it.id, v_need, nullif(trim(l->>'remarks'), '')) returning id into v_line;
    v_val := 0;
    for b in
      select bb.id, bb.remaining_qty, bb.rate from india_batches bb join india_purchases pp on pp.id = bb.purchase_id
       where bb.item_id = it.id and bb.remaining_qty > 0 and pp.purchase_date <= v_date
       order by pp.purchase_date, bb.id for update of bb
    loop
      exit when v_need <= 0;
      v_take := least(v_need, b.remaining_qty);
      update india_batches set remaining_qty = remaining_qty - v_take where id = b.id;
      insert into india_release_alloc (release_line_id, batch_id, qty, rate) values (v_line, b.id, v_take, b.rate);
      v_val := v_val + v_take * b.rate;
      v_need := v_need - v_take;
    end loop;
    update india_release_lines set value = round(v_val, 2) where id = v_line;
  end loop;
  if i = 0 then raise exception 'Enter a quantity for at least one item'; end if;
  update india_releases set value = (select coalesce(sum(value), 0) from india_release_lines where release_id = v.id) where id = v.id returning * into v;
  return v;
end $$;
create or replace function india_unrelease_internal(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  for a in select al.batch_id, al.qty from india_release_alloc al join india_release_lines rl on rl.id = al.release_line_id where rl.release_id = p_id loop
    update india_batches set remaining_qty = remaining_qty + a.qty where id = a.batch_id;
  end loop;
  delete from india_releases where id = p_id;
end $$;
revoke execute on function india_release_internal(jsonb) from public, anon, authenticated;
revoke execute on function india_unrelease_internal(bigint) from public, anon, authenticated;

create or replace function india_save_release(p jsonb) returns india_releases
language plpgsql security definer set search_path = public as $$
declare l jsonb;
begin
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    if coalesce((l->>'qty')::numeric, 0) > 0 then perform india_assert_item((l->>'item_id')::bigint); end if;
  end loop;
  return india_release_internal(p);
end $$;
create or replace function india_delete_release(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if exists (select 1 from india_sales where release_id = p_id) then raise exception 'This stock was released by a sales invoice — cancel the invoice instead.'; end if;
  for r in select item_id from india_release_lines where release_id = p_id loop perform india_assert_item(r.item_id); end loop;
  perform india_unrelease_internal(p_id);
end $$;

-- Balance / ledger readable by inventory teams and finance
create or replace function india_stock_balance(p_as_of date default current_date)
returns table (item_id bigint, code text, name text, unit text, hsn text, min_stock numeric,
               purchased numeric, released numeric, available numeric, value numeric, last_purchase date, last_release date,
               category text, for_product text, size text, image_url text, last_rate numeric, is_low boolean)
language sql stable security definer set search_path = public as $$
  with bt as (
    select b.id, b.item_id, b.qty, b.rate, pp.purchase_date from india_batches b join india_purchases pp on pp.id = b.purchase_id
    where pp.purchase_date <= p_as_of
  ), used as (
    select a.batch_id, sum(a.qty) as qty
    from india_release_alloc a join india_release_lines rl on rl.id = a.release_line_id join india_releases r on r.id = rl.release_id
    where r.release_date <= p_as_of group by a.batch_id
  ), rel as (
    select rl.item_id, sum(rl.qty) as qty, max(r.release_date) as last_date
    from india_release_lines rl join india_releases r on r.id = rl.release_id where r.release_date <= p_as_of group by rl.item_id
  ), agg as (
    select i.id, i.code, i.name, i.unit, i.hsn, i.min_stock, i.category, i.for_product, i.size, i.image_url,
           coalesce(sum(bt.qty), 0) as purchased, coalesce(max(rel.qty), 0) as released,
           coalesce(sum(bt.qty - coalesce(u.qty, 0)), 0) as available,
           round(coalesce(sum((bt.qty - coalesce(u.qty, 0)) * bt.rate), 0), 2) as value,
           max(bt.purchase_date) as last_purchase, max(rel.last_date) as last_release,
           (select b2.rate from india_batches b2 join india_purchases p2 on p2.id = b2.purchase_id
             where b2.item_id = i.id and p2.purchase_date <= p_as_of order by p2.purchase_date desc, b2.id desc limit 1) as last_rate
    from india_items i
    left join bt on bt.item_id = i.id left join used u on u.batch_id = bt.id left join rel on rel.item_id = i.id
    where india_can_read() and (i.is_active or exists (select 1 from india_batches x where x.item_id = i.id))
    group by i.id
  )
  select id, code, name, unit, hsn, min_stock, purchased, released, available, value, last_purchase, last_release,
         category, for_product, size, image_url, last_rate, (min_stock > 0 and available <= min_stock)
  from agg order by category, name
$$;
create or replace function india_stock_ledger(p_item bigint, p_from date, p_to date)
returns table (seq bigint, tx_date date, doc_no text, kind text, party text, qty_in numeric, qty_out numeric, rate numeric, value numeric, balance numeric)
language sql stable security definer set search_path = public as $$
  with mv as (
    select pp.purchase_date as d, pp.doc_no, 'IN'::text as kind, concat_ws(' · ', pp.supplier, 'Bill ' || pp.bill_no) as party,
           b.qty as qin, 0::numeric as qout, b.rate, b.value, pp.created_at as ts
    from india_batches b join india_purchases pp on pp.id = b.purchase_id where b.item_id = p_item
    union all
    select r.release_date, r.doc_no, 'OUT', coalesce(rl.remarks, r.notes), 0, rl.qty,
           case when rl.qty > 0 then round(rl.value / rl.qty, 4) end, rl.value, r.created_at
    from india_release_lines rl join india_releases r on r.id = rl.release_id where rl.item_id = p_item
  ), opening as (select coalesce(sum(qin - qout), 0) as bal from mv where d < p_from)
  select * from (
    select 0::bigint, null::date, 'OPENING', 'OPENING', null, null::numeric, null::numeric, null::numeric, null::numeric, (select bal from opening)
    where india_can_read()
    union all
    select row_number() over (order by d, ts, doc_no), d, doc_no, kind, party, qin, qout, rate, value,
           (select bal from opening) + sum(qin - qout) over (order by d, ts, doc_no)
    from mv where d between p_from and p_to and india_can_read()
  ) x order by 1
$$;

-- ---------------------------------------------------------------- exports: shipping bill (GSTR-1 6A, refund)
alter table export_invoices
  add column if not exists export_type        text not null default 'WOPAY' check (export_type in ('WOPAY','WPAY')),
  add column if not exists shipping_bill_no   text,
  add column if not exists shipping_bill_date date,
  add column if not exists port_code          text,
  add column if not exists fob_inr            numeric(16,2),
  add column if not exists igst_rate          numeric(5,2) not null default 0;

-- Filed periods cannot be changed (e-way bill / vehicle updates still allowed).
create or replace function trg_export_invoice_lock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then perform gst_assert_open(old.invoice_date); return old; end if;
  if (new.lines, new.total_amount, new.invoice_no, new.invoice_date, new.currency, new.exchange_rate, new.shipping_bill_no, new.export_type)
     is distinct from (old.lines, old.total_amount, old.invoice_no, old.invoice_date, old.currency, old.exchange_rate, old.shipping_bill_no, old.export_type) then
    perform gst_assert_open(old.invoice_date);
    perform gst_assert_open(new.invoice_date);
  end if;
  return new;
end $$;
drop trigger if exists export_invoice_lock on export_invoices;
create trigger export_invoice_lock before update or delete on export_invoices for each row execute function trg_export_invoice_lock();
revoke execute on function trg_export_invoice_lock() from public, anon, authenticated;

-- ---------------------------------------------------------------- domestic sales (GST tax invoice)
insert into doc_sequences (key, prefix) values ('IND_SAL', 'TI'), ('IND_PAY', 'PV'), ('IND_EXP', 'EX') on conflict (key) do nothing;

create table if not exists india_sales (
  id              bigint generated always as identity primary key,
  doc_no          text not null unique,
  invoice_date    date not null default current_date,
  customer_id     bigint references india_customers(id),
  customer_name   text not null,
  gstin           text,                       -- empty = unregistered (B2C)
  place_of_supply text not null,              -- e.g. 33-Tamil Nadu
  reverse_charge  boolean not null default false,
  notes           text,
  taxable         numeric(16,2) not null default 0,
  cgst            numeric(16,2) not null default 0,
  sgst            numeric(16,2) not null default 0,
  igst            numeric(16,2) not null default 0,
  round_off       numeric(8,2)  not null default 0,
  total           numeric(16,2) not null default 0,
  status          text not null default 'ACTIVE' check (status in ('ACTIVE','CANCELLED')),
  release_id      bigint references india_releases(id) on delete set null,
  created_by      uuid references profiles(id) default auth.uid(),
  created_at      timestamptz not null default now()
);
create table if not exists india_sale_lines (
  id          bigint generated always as identity primary key,
  sale_id     bigint not null references india_sales(id) on delete cascade,
  line_no     int not null default 0,
  item_id     bigint references india_items(id),
  description text not null,
  hsn         text,
  unit        text,
  qty         numeric(14,3) not null check (qty > 0),
  rate        numeric(14,4) not null default 0,
  taxable     numeric(16,2) not null default 0,
  cgst_rate   numeric(5,2) not null default 0, sgst_rate numeric(5,2) not null default 0, igst_rate numeric(5,2) not null default 0,
  cgst        numeric(16,2) not null default 0, sgst numeric(16,2) not null default 0, igst numeric(16,2) not null default 0,
  total       numeric(16,2) not null default 0
);

/**
 * p: {invoice_date, customer_id? | customer_name, gstin?, place_of_supply?, reverse_charge?, notes, release_stock (default true),
 *     lines:[{item_id?, description?, hsn?, unit?, qty, rate, gst_rate? | cgst_rate/sgst_rate/igst_rate}]}
 * Intra-state (place of supply = our state) -> CGST + SGST (half each), else IGST.  Stock released FIFO for item lines.
 */
create or replace function india_save_sale(p jsonb) returns india_sales
language plpgsql security definer set search_path = public as $$
declare
  v india_sales%rowtype; c india_customers%rowtype; l jsonb; i int := 0; it india_items%rowtype;
  v_date date := coalesce(nullif(p->>'invoice_date','')::date, current_date);
  v_home text := left(coalesce((select state from gst_settings where id = 1), '33'), 2);
  v_pos text; v_intra boolean; v_qty numeric; v_rate numeric; v_tx numeric; v_gr numeric; v_c numeric; v_s numeric; v_g numeric;
  v_rel jsonb := '[]'::jsonb; v_r india_releases%rowtype; v_sum numeric;
begin
  if not (can('india_accounts') or can('india_stock')) then raise exception 'You do not have permission for sales invoices' using errcode = '42501'; end if;
  perform gst_assert_open(v_date);
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one item'; end if;
  if nullif(p->>'customer_id','') is not null then select * into c from india_customers where id = (p->>'customer_id')::bigint; end if;
  if coalesce(c.name, nullif(trim(p->>'customer_name'),'')) is null then raise exception 'Select or enter the customer'; end if;
  v_pos := coalesce(nullif(p->>'place_of_supply',''), c.state, (select state from gst_settings where id = 1), '33-Tamil Nadu');
  v_intra := left(v_pos, 2) = v_home;
  insert into india_sales (doc_no, invoice_date, customer_id, customer_name, gstin, place_of_supply, reverse_charge, notes)
  values (next_doc_no('IND_SAL'), v_date, c.id, coalesce(c.name, trim(p->>'customer_name')),
          nullif(upper(trim(coalesce(c.gstin, p->>'gstin'))), ''), v_pos, coalesce((p->>'reverse_charge')::boolean, false), nullif(trim(p->>'notes'),''))
  returning * into v;
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_qty := coalesce((l->>'qty')::numeric, 0);
    continue when v_qty <= 0;
    it := null;
    if nullif(l->>'item_id','') is not null then select * into it from india_items where id = (l->>'item_id')::bigint; end if;
    i := i + 1;
    v_rate := round(coalesce(nullif(l->>'rate','')::numeric, it.sell_price, 0), 4);
    v_tx := round(v_qty * v_rate, 2);
    v_gr := coalesce(nullif(l->>'gst_rate','')::numeric,
                     nullif(coalesce((l->>'cgst_rate')::numeric,0) + coalesce((l->>'sgst_rate')::numeric,0) + coalesce((l->>'igst_rate')::numeric,0), 0),
                     case when v_intra then it.sell_cgst + it.sell_sgst else it.sell_igst end,
                     it.sell_igst, 0);
    if v_intra then v_c := round(v_tx * v_gr / 200, 2); v_s := v_c; v_g := 0;
    else v_c := 0; v_s := 0; v_g := round(v_tx * v_gr / 100, 2); end if;
    insert into india_sale_lines (sale_id, line_no, item_id, description, hsn, unit, qty, rate, taxable, cgst_rate, sgst_rate, igst_rate, cgst, sgst, igst, total)
    values (v.id, i, it.id, coalesce(nullif(trim(l->>'description'),''), it.name, 'Item'), coalesce(nullif(l->>'hsn',''), it.hsn),
            coalesce(nullif(l->>'unit',''), it.unit, 'NOS'), v_qty, v_rate, v_tx,
            case when v_intra then v_gr / 2 else 0 end, case when v_intra then v_gr / 2 else 0 end, case when v_intra then 0 else v_gr end,
            v_c, v_s, v_g, v_tx + v_c + v_s + v_g);
    if it.id is not null then
      if v_rate > 0 then update india_items set sell_price = v_rate where id = it.id; end if;
      if coalesce((p->>'release_stock')::boolean, true) and it.category = 'GOODS' then
        v_rel := v_rel || jsonb_build_object('item_id', it.id, 'qty', v_qty, 'remarks', 'Sale ' || v.doc_no);
      end if;
    end if;
  end loop;
  if i = 0 then raise exception 'Enter a quantity for at least one item'; end if;
  select sum(taxable), sum(cgst), sum(sgst), sum(igst), sum(total) into v.taxable, v.cgst, v.sgst, v.igst, v_sum from india_sale_lines where sale_id = v.id;
  update india_sales set taxable = v.taxable, cgst = v.cgst, sgst = v.sgst, igst = v.igst,
         round_off = round(v_sum) - v_sum, total = round(v_sum)
   where id = v.id returning * into v;
  if jsonb_array_length(v_rel) > 0 then
    v_r := india_release_internal(jsonb_build_object('release_date', v_date, 'notes', 'Sales invoice ' || v.doc_no || ' · ' || v.customer_name, 'lines', v_rel));
    update india_sales set release_id = v_r.id where id = v.id returning * into v;
  end if;
  return v;
end $$;

create or replace function india_cancel_sale(p_id bigint) returns india_sales
language plpgsql security definer set search_path = public as $$
declare v india_sales%rowtype;
begin
  if not (can('india_accounts') or can('india_stock')) then raise exception 'You do not have permission' using errcode = '42501'; end if;
  select * into v from india_sales where id = p_id for update;
  if not found then raise exception 'Invoice not found'; end if;
  perform gst_assert_open(v.invoice_date);
  if v.status = 'CANCELLED' then return v; end if;
  if v.release_id is not null then perform india_unrelease_internal(v.release_id); end if;
  update india_sales set status = 'CANCELLED', release_id = null where id = p_id returning * into v;
  return v;
end $$;

-- ---------------------------------------------------------------- money: accounts, payments / receipts, expenses
create table if not exists india_bank_accounts (
  id bigint generated always as identity primary key,
  name text not null unique, kind text not null default 'BANK' check (kind in ('BANK','CASH')),
  account_no text, ifsc text, opening_balance numeric(16,2) not null default 0, opening_date date,
  is_active boolean not null default true
);
insert into india_bank_accounts (name, kind) values ('Cash', 'CASH') on conflict (name) do nothing;

create table if not exists india_payments (
  id                bigint generated always as identity primary key,
  doc_no            text not null unique default '',
  pay_date          date not null default current_date,
  direction         text not null check (direction in ('IN','OUT')),     -- IN = received, OUT = paid
  party_type        text not null check (party_type in ('SUPPLIER','CUSTOMER','EXPORT','OTHER')),
  supplier_id       bigint references india_suppliers(id),
  customer_id       bigint references india_customers(id),
  export_invoice_id bigint references export_invoices(id) on delete set null,
  sale_id           bigint references india_sales(id) on delete set null,
  party_name        text,
  account_id        bigint references india_bank_accounts(id),
  amount            numeric(16,2) not null check (amount > 0),           -- INR
  currency          text, foreign_amount numeric(16,2),                   -- export realisation
  mode              text, reference text,
  brc_no            text, brc_date date,                                  -- e-BRC / FIRC
  notes             text,
  created_by        uuid references profiles(id) default auth.uid(),
  created_at        timestamptz not null default now()
);
create table if not exists india_expenses (
  id           bigint generated always as identity primary key,
  doc_no       text not null unique default '',
  exp_date     date not null default current_date,
  head         text not null,                                    -- Freight, Rent, Salary, Electricity, Packing ...
  supplier_id  bigint references india_suppliers(id),
  party_name   text, bill_no text,
  taxable      numeric(16,2) not null default 0,
  cgst_rate numeric(5,2) not null default 0, sgst_rate numeric(5,2) not null default 0, igst_rate numeric(5,2) not null default 0,
  cgst numeric(16,2) not null default 0, sgst numeric(16,2) not null default 0, igst numeric(16,2) not null default 0,
  total        numeric(16,2) not null default 0,
  itc_eligible boolean not null default true,
  account_id   bigint references india_bank_accounts(id),         -- paid from (empty = not paid yet)
  notes        text,
  created_by   uuid references profiles(id) default auth.uid(),
  created_at   timestamptz not null default now()
);
create table if not exists gst_2b (
  period      text primary key,     -- YYYY-MM
  data        jsonb not null,
  file_name   text,
  uploaded_by uuid references profiles(id) default auth.uid(),
  uploaded_at timestamptz not null default now()
);

-- numbers + period lock for payments / expenses
create or replace function trg_india_payment() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  if tg_op in ('UPDATE','DELETE') then perform gst_assert_open(old.pay_date); end if;
  if tg_op = 'DELETE' then return old; end if;
  perform gst_assert_open(new.pay_date);
  if tg_op = 'INSERT' and coalesce(new.doc_no, '') = '' then new.doc_no := next_doc_no('IND_PAY'); end if;
  return new;
end $fn$;
create or replace function trg_india_expense() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  if tg_op in ('UPDATE','DELETE') then perform gst_assert_open(old.exp_date); end if;
  if tg_op = 'DELETE' then return old; end if;
  perform gst_assert_open(new.exp_date);
  if tg_op = 'INSERT' and coalesce(new.doc_no, '') = '' then new.doc_no := next_doc_no('IND_EXP'); end if;
  new.cgst := round(new.taxable * new.cgst_rate / 100, 2);
  new.sgst := round(new.taxable * new.sgst_rate / 100, 2);
  new.igst := round(new.taxable * new.igst_rate / 100, 2);
  new.total := new.taxable + new.cgst + new.sgst + new.igst;
  return new;
end $fn$;
drop trigger if exists india_payments_money on india_payments;
create trigger india_payments_money before insert or update or delete on india_payments for each row execute function trg_india_payment();
drop trigger if exists india_expenses_money on india_expenses;
create trigger india_expenses_money before insert or update or delete on india_expenses for each row execute function trg_india_expense();
revoke execute on function trg_india_payment() from public, anon, authenticated;
revoke execute on function trg_india_expense() from public, anon, authenticated;

-- ---------------------------------------------------------------- security for the new tables
do $$
declare t text;
begin
  foreach t in array array['india_suppliers','india_customers','gst_settings','gst_periods','india_sales','india_sale_lines',
                           'india_bank_accounts','india_payments','india_expenses','gst_2b'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "acc_read" on %I', t);
    execute format('drop policy if exists "acc_write" on %I', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
end $$;
-- suppliers: inventory teams pick them on inward; finance maintains them
create policy "acc_read" on india_suppliers for select to authenticated using (india_can_read());
create policy "acc_write" on india_suppliers for all to authenticated using (can('india_accounts') or can('india_stock') or can('india_packing')) with check (can('india_accounts') or can('india_stock') or can('india_packing'));
create policy "acc_read" on india_customers for select to authenticated using (can('india_accounts') or can('india_stock'));
create policy "acc_write" on india_customers for all to authenticated using (can('india_accounts') or can('india_stock')) with check (can('india_accounts') or can('india_stock'));
create policy "acc_read" on gst_settings for select to authenticated using (india_can_read() or can('export_invoice'));
create policy "acc_write" on gst_settings for update to authenticated using (can('india_accounts') or can('settings')) with check (can('india_accounts') or can('settings'));
create policy "acc_read" on gst_periods for select to authenticated using (india_can_read() or can('export_invoice'));
create policy "acc_write" on gst_periods for all to authenticated using (can('gst_lock')) with check (can('gst_lock'));
create policy "acc_read" on india_sales for select to authenticated using (can('india_accounts') or can('india_stock'));
create policy "acc_read" on india_sale_lines for select to authenticated using (exists (select 1 from india_sales s where s.id = sale_id));
revoke insert, update, delete on india_sales, india_sale_lines from authenticated;   -- only through india_save_sale / india_cancel_sale
do $$
declare t text;
begin
  foreach t in array array['india_bank_accounts','india_payments','india_expenses','gst_2b'] loop
    execute format('create policy "acc_read" on %I for select to authenticated using (can(''india_accounts''))', t);
    execute format('create policy "acc_write" on %I for all to authenticated using (can(''india_accounts'')) with check (can(''india_accounts''))', t);
  end loop;
end $$;

do $$
declare f text;
begin
  foreach f in array array['india_save_purchase(jsonb)','india_delete_purchase(bigint)','india_save_release(jsonb)','india_delete_release(bigint)',
                           'india_stock_balance(date)','india_stock_ledger(bigint, date, date)','india_save_sale(jsonb)','india_cancel_sale(bigint)',
                           'gst_period_locked(date)','india_can_read()'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
