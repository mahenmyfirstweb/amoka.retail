-- =====================================================================
-- amoka.retail ERP & POS  |  30 - India warehouse stock (Madurai): purchase intake & release for packing
--   india_items           : own item list (unit, HSN, GST %, minimum stock)
--   india_purchases/_batches : intake = purchase bill; every line is a stock batch (qty, rate without GST, GST)
--   india_releases/_lines    : outtake = stock released for packing
--   india_release_alloc      : FIFO — which purchase batch each released quantity came from (oldest first)
--   Reports: india_stock_balance(as_of) and india_stock_ledger(item, from, to)
-- Permission area "india_stock" (Exporter, Admin, Manager by default).
-- Run once in Supabase SQL Editor.
-- =====================================================================

insert into role_permissions (area, role) values
  ('india_stock', 'EXPORTER'), ('india_stock', 'ADMIN'), ('india_stock', 'MANAGER')
on conflict do nothing;

insert into doc_sequences (key, prefix) values ('IND_PUR', 'IP'), ('IND_REL', 'IR') on conflict (key) do nothing;

-- ---------- Items ----------
create table if not exists india_items (
  id         bigint generated always as identity primary key,
  code       text not null unique,
  name       text not null,
  unit       text not null default 'KG' check (unit in ('KG','PCS','CTN','BAG','BOX','LTR','NOS','PKT')),
  hsn        text,
  gst_rate   numeric(5,2) not null default 0,
  min_stock  numeric(14,3) not null default 0,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------- Intake (purchases) ----------
create table if not exists india_purchases (
  id             bigint generated always as identity primary key,
  doc_no         text not null unique,
  purchase_date  date not null default current_date,
  supplier       text,
  bill_no        text,
  notes          text,
  value          numeric(16,2) not null default 0,   -- without GST
  gst_amount     numeric(16,2) not null default 0,
  total          numeric(16,2) not null default 0,
  created_by     uuid references profiles(id) default auth.uid(),
  created_at     timestamptz not null default now()
);
create table if not exists india_batches (
  id             bigint generated always as identity primary key,
  purchase_id    bigint not null references india_purchases(id) on delete cascade,
  line_no        int not null default 0,
  item_id        bigint not null references india_items(id),
  qty            numeric(14,3) not null check (qty > 0),
  rate           numeric(14,4) not null default 0,     -- per unit, without GST
  value          numeric(16,2) not null default 0,     -- qty x rate (without GST)
  gst_rate       numeric(5,2) not null default 0,
  gst_amount     numeric(16,2) not null default 0,
  total          numeric(16,2) not null default 0,
  remaining_qty  numeric(14,3) not null              -- still available (FIFO)
);
create index if not exists india_batches_item_idx on india_batches (item_id);

-- ---------- Outtake (release for packing) ----------
create table if not exists india_releases (
  id            bigint generated always as identity primary key,
  doc_no        text not null unique,
  release_date  date not null default current_date,
  notes         text,
  value         numeric(16,2) not null default 0,    -- FIFO cost of the released stock (without GST)
  created_by    uuid references profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create table if not exists india_release_lines (
  id          bigint generated always as identity primary key,
  release_id  bigint not null references india_releases(id) on delete cascade,
  line_no     int not null default 0,
  item_id     bigint not null references india_items(id),
  qty         numeric(14,3) not null check (qty > 0),
  value       numeric(16,2) not null default 0,
  remarks     text
);
create table if not exists india_release_alloc (
  id               bigint generated always as identity primary key,
  release_line_id  bigint not null references india_release_lines(id) on delete cascade,
  batch_id         bigint not null references india_batches(id),
  qty              numeric(14,3) not null check (qty > 0),
  rate             numeric(14,4) not null
);
create index if not exists india_release_alloc_batch_idx on india_release_alloc (batch_id);

-- ---------- Security ----------
do $$
declare t text;
begin
  foreach t in array array['india_items','india_purchases','india_batches','india_releases','india_release_lines','india_release_alloc'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "india_read" on %I', t);
    execute format('create policy "india_read" on %I for select to authenticated using (can(''india_stock''))', t);
    execute format('grant select on %I to authenticated', t);
  end loop;
end $$;
-- Items are edited directly; stock documents only through the functions below.
drop policy if exists "india_items_insert" on india_items;
drop policy if exists "india_items_update" on india_items;
create policy "india_items_insert" on india_items for insert to authenticated with check (can('india_stock'));
create policy "india_items_update" on india_items for update to authenticated using (can('india_stock')) with check (can('india_stock'));
grant insert, update on india_items to authenticated;

-- ---------- Intake ----------
/** p: {purchase_date, supplier, bill_no, notes, lines:[{item_id, qty, rate, gst_rate, gst_amount?}]}  gst_amount empty = value x gst_rate % */
create or replace function india_save_purchase(p jsonb) returns india_purchases
language plpgsql security definer set search_path = public as $$
declare v india_purchases%rowtype; l jsonb; i int := 0; v_qty numeric; v_rate numeric; v_val numeric; v_gr numeric; v_gst numeric;
begin
  perform assert_can('india_stock');
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one item'; end if;
  insert into india_purchases (doc_no, purchase_date, supplier, bill_no, notes)
  values (next_doc_no('IND_PUR'), coalesce((p->>'purchase_date')::date, current_date), nullif(trim(p->>'supplier'), ''),
          nullif(trim(p->>'bill_no'), ''), nullif(trim(p->>'notes'), ''))
  returning * into v;
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_qty := coalesce((l->>'qty')::numeric, 0);
    continue when v_qty <= 0;
    if not exists (select 1 from india_items where id = (l->>'item_id')::bigint) then raise exception 'Select the item on every line'; end if;
    i := i + 1;
    v_rate := round(coalesce((l->>'rate')::numeric, 0), 4);
    v_val := round(v_qty * v_rate, 2);
    v_gr := coalesce((l->>'gst_rate')::numeric, 0);
    v_gst := round(coalesce(nullif(l->>'gst_amount', '')::numeric, v_val * v_gr / 100), 2);
    insert into india_batches (purchase_id, line_no, item_id, qty, rate, value, gst_rate, gst_amount, total, remaining_qty)
    values (v.id, i, (l->>'item_id')::bigint, v_qty, v_rate, v_val, v_gr, v_gst, v_val + v_gst, v_qty);
  end loop;
  if i = 0 then raise exception 'Enter a quantity for at least one item'; end if;
  update india_purchases set
    value = (select coalesce(sum(value), 0) from india_batches where purchase_id = v.id),
    gst_amount = (select coalesce(sum(gst_amount), 0) from india_batches where purchase_id = v.id),
    total = (select coalesce(sum(total), 0) from india_batches where purchase_id = v.id)
  where id = v.id returning * into v;
  return v;
end $$;

/** Delete a purchase — only while none of its stock has been released. */
create or replace function india_delete_purchase(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_can('india_stock');
  if exists (select 1 from india_batches b join india_release_alloc a on a.batch_id = b.id where b.purchase_id = p_id) then
    raise exception 'Stock from this purchase has already been released for packing. Delete those releases first.';
  end if;
  delete from india_purchases where id = p_id;
end $$;

-- ---------- Outtake (FIFO) ----------
/** p: {release_date, notes, lines:[{item_id, qty, remarks?}]}  Uses the oldest purchase batches first (bought on or before the release date). */
create or replace function india_save_release(p jsonb) returns india_releases
language plpgsql security definer set search_path = public as $$
declare
  v india_releases%rowtype; l jsonb; i int := 0; v_line bigint; v_need numeric; v_take numeric; v_avail numeric; v_val numeric;
  b record; it india_items%rowtype; v_date date := coalesce((p->>'release_date')::date, current_date);
begin
  perform assert_can('india_stock');
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one item'; end if;
  insert into india_releases (doc_no, release_date, notes)
  values (next_doc_no('IND_REL'), v_date, nullif(trim(p->>'notes'), ''))
  returning * into v;
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_need := coalesce((l->>'qty')::numeric, 0);
    continue when v_need <= 0;
    select * into it from india_items where id = (l->>'item_id')::bigint;
    if not found then raise exception 'Select the item on every line'; end if;
    select coalesce(sum(remaining_qty), 0) into v_avail
      from india_batches bb join india_purchases pp on pp.id = bb.purchase_id
     where bb.item_id = it.id and pp.purchase_date <= v_date;
    if v_avail + 0.0005 < v_need then
      raise exception '% — only % % available on % (asked %)', it.name, rtrim(rtrim(round(v_avail, 3)::text, '0'), '.'), it.unit,
        to_char(v_date, 'DD/MM/YYYY'), rtrim(rtrim(round(v_need, 3)::text, '0'), '.');
    end if;
    i := i + 1;
    insert into india_release_lines (release_id, line_no, item_id, qty, remarks)
    values (v.id, i, it.id, v_need, nullif(trim(l->>'remarks'), '')) returning id into v_line;
    v_val := 0;
    for b in
      select bb.id, bb.remaining_qty, bb.rate
        from india_batches bb join india_purchases pp on pp.id = bb.purchase_id
       where bb.item_id = it.id and bb.remaining_qty > 0 and pp.purchase_date <= v_date
       order by pp.purchase_date, bb.id
       for update of bb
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
  update india_releases set value = (select coalesce(sum(value), 0) from india_release_lines where release_id = v.id)
   where id = v.id returning * into v;
  return v;
end $$;

/** Delete a release: the quantities go back to the purchase batches they came from. */
create or replace function india_delete_release(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  perform assert_can('india_stock');
  for a in select al.batch_id, al.qty from india_release_alloc al join india_release_lines rl on rl.id = al.release_line_id where rl.release_id = p_id loop
    update india_batches set remaining_qty = remaining_qty + a.qty where id = a.batch_id;
  end loop;
  delete from india_releases where id = p_id;
end $$;

-- ---------- Reports ----------
/** Stock of every item on a date (past or future): purchased, released, available qty and FIFO value of what is left. */
create or replace function india_stock_balance(p_as_of date default current_date)
returns table (item_id bigint, code text, name text, unit text, hsn text, min_stock numeric,
               purchased numeric, released numeric, available numeric, value numeric, last_purchase date, last_release date)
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
    from india_release_lines rl join india_releases r on r.id = rl.release_id
    where r.release_date <= p_as_of group by rl.item_id
  )
  select i.id, i.code, i.name, i.unit, i.hsn, i.min_stock,
         coalesce(sum(bt.qty), 0),
         coalesce(max(rel.qty), 0),
         coalesce(sum(bt.qty - coalesce(u.qty, 0)), 0),
         round(coalesce(sum((bt.qty - coalesce(u.qty, 0)) * bt.rate), 0), 2),
         max(bt.purchase_date),
         max(rel.last_date)
  from india_items i
  left join bt on bt.item_id = i.id
  left join used u on u.batch_id = bt.id
  left join rel on rel.item_id = i.id
  where can('india_stock') and (i.is_active or exists (select 1 from india_batches x where x.item_id = i.id))
  group by i.id, i.code, i.name, i.unit, i.hsn, i.min_stock
  order by i.name
$$;

/** Movements of one item with running balance. */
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
  ), opening as (
    select coalesce(sum(qin - qout), 0) as bal from mv where d < p_from
  )
  select * from (
    select 0::bigint, null::date, 'OPENING', 'OPENING', null, null::numeric, null::numeric, null::numeric, null::numeric, (select bal from opening)
    where can('india_stock')
    union all
    select row_number() over (order by d, ts, doc_no), d, doc_no, kind, party, qin, qout, rate, value,
           (select bal from opening) + sum(qin - qout) over (order by d, ts, doc_no)
    from mv where d between p_from and p_to and can('india_stock')
  ) x order by 1
$$;

do $$
declare f text;
begin
  foreach f in array array['india_save_purchase(jsonb)','india_delete_purchase(bigint)','india_save_release(jsonb)',
                           'india_delete_release(bigint)','india_stock_balance(date)','india_stock_ledger(bigint, date, date)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
