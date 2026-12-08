-- =====================================================================
-- India (Madurai warehouse) stock adjustment.
--   + lines add stock at the item's last purchase rate (a hidden inward, no GST)
--   - lines take stock out, oldest purchase first (a hidden release)
-- Adjustments are kept out of the purchase / release lists, GST registers and supplier balances.
-- =====================================================================

insert into doc_sequences (key, prefix) values ('IND_ADJ', 'IA') on conflict (key) do nothing;

create table if not exists india_adjustments (
  id          bigint generated always as identity primary key,
  doc_no      text not null unique,
  adj_date    date not null default current_date,
  reason      text not null,
  notes       text,
  value_in    numeric(16,2) not null default 0,
  value_out   numeric(16,2) not null default 0,
  created_by  uuid references profiles(id) default auth.uid(),
  created_by_name text,
  created_at  timestamptz not null default now()
);
alter table india_purchases add column if not exists adjustment_id bigint references india_adjustments(id) on delete cascade;
alter table india_releases  add column if not exists adjustment_id bigint references india_adjustments(id) on delete cascade;
create index if not exists india_purchases_adj_idx on india_purchases (adjustment_id) where adjustment_id is not null;
create index if not exists india_releases_adj_idx on india_releases (adjustment_id) where adjustment_id is not null;

alter table india_adjustments enable row level security;
drop policy if exists "india_read" on india_adjustments;
create policy "india_read" on india_adjustments for select to authenticated using (india_can_read());
grant select on india_adjustments to authenticated;

-- Release internals: optional fixed doc_no (used by adjustments), otherwise the next IR number.
create or replace function india_release_internal(p jsonb) returns india_releases
language plpgsql security definer set search_path = public as $$
declare
  v india_releases%rowtype; l jsonb; i int := 0; v_line bigint; v_need numeric; v_take numeric; v_avail numeric; v_val numeric;
  b record; it india_items%rowtype; v_date date := coalesce(nullif(p->>'release_date','')::date, current_date);
begin
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one item'; end if;
  insert into india_releases (doc_no, release_date, notes)
  values (coalesce(nullif(p->>'doc_no', ''), next_doc_no('IND_REL')), v_date, nullif(trim(p->>'notes'), '')) returning * into v;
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
revoke execute on function india_release_internal(jsonb) from public, anon, authenticated;

-- Releases made by an adjustment are removed with the adjustment.
create or replace function india_delete_release(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if exists (select 1 from india_sales where release_id = p_id) then raise exception 'This stock was released by a sales invoice — cancel the invoice instead.'; end if;
  if exists (select 1 from india_releases where id = p_id and adjustment_id is not null) then raise exception 'This is part of a stock adjustment — delete the adjustment instead.'; end if;
  for r in select item_id from india_release_lines where release_id = p_id loop perform india_assert_item(r.item_id); end loop;
  perform india_unrelease_internal(p_id);
end $$;

/**
 * p: {adj_date, reason, notes, lines:[{item_id, qty (+ adds, - removes), remarks}]}
 */
create or replace function india_save_adjustment(p jsonb) returns india_adjustments
language plpgsql security definer set search_path = public as $$
declare
  v india_adjustments%rowtype; l jsonb; v_q numeric; v_item bigint; v_rate numeric; i int := 0;
  v_pur india_purchases%rowtype; v_rel india_releases%rowtype; v_out jsonb := '[]'::jsonb;
  v_date date := coalesce(nullif(p->>'adj_date','')::date, current_date);
begin
  if nullif(trim(p->>'reason'), '') is null then raise exception 'Select the stock adjustment type'; end if;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    v_q := coalesce(nullif(l->>'qty','')::numeric, 0);
    if v_q <> 0 then perform india_assert_item((l->>'item_id')::bigint); i := i + 1; end if;
  end loop;
  if i = 0 then raise exception 'Enter the adjust quantity for at least one item'; end if;

  insert into india_adjustments (doc_no, adj_date, reason, notes, created_by_name)
  values (next_doc_no('IND_ADJ'), v_date, trim(p->>'reason'), nullif(trim(p->>'notes'), ''),
          (select full_name from profiles where id = auth.uid()))
  returning * into v;

  i := 0;
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_q := coalesce(nullif(l->>'qty','')::numeric, 0);
    v_item := (l->>'item_id')::bigint;
    if v_q > 0 then
      if v_pur.id is null then
        insert into india_purchases (doc_no, purchase_date, bill_date, supplier, notes, itc_eligible, adjustment_id)
        values (v.doc_no || '+', v_date, v_date, 'Stock adjustment: ' || v.reason, v.notes, false, v.id)
        returning * into v_pur;
      end if;
      -- value at the last purchase rate on or before the date (else the item's purchase price)
      select b.rate into v_rate from india_batches b join india_purchases pp on pp.id = b.purchase_id
       where b.item_id = v_item and pp.purchase_date <= v_date and pp.adjustment_id is null
       order by pp.purchase_date desc, b.id desc limit 1;
      v_rate := round(coalesce(v_rate, (select purchase_price from india_items where id = v_item), 0), 4);
      i := i + 1;
      insert into india_batches (purchase_id, line_no, item_id, qty, rate, value, gst_rate, gst_amount, total, remaining_qty)
      values (v_pur.id, i, v_item, v_q, v_rate, round(v_q * v_rate, 2), 0, 0, round(v_q * v_rate, 2), v_q);
    elsif v_q < 0 then
      v_out := v_out || jsonb_build_object('item_id', v_item, 'qty', -v_q, 'remarks', l->>'remarks');
    end if;
  end loop;
  if v_pur.id is not null then
    update india_purchases set value = (select coalesce(sum(value), 0) from india_batches where purchase_id = v_pur.id),
                               total = (select coalesce(sum(total), 0) from india_batches where purchase_id = v_pur.id)
     where id = v_pur.id returning * into v_pur;
  end if;
  if jsonb_array_length(v_out) > 0 then
    v_rel := india_release_internal(jsonb_build_object('doc_no', v.doc_no || '-', 'release_date', v_date,
               'notes', 'Stock adjustment: ' || v.reason, 'lines', v_out));
    update india_releases set adjustment_id = v.id where id = v_rel.id;
  end if;
  update india_adjustments set value_in = coalesce(v_pur.value, 0), value_out = coalesce(v_rel.value, 0) where id = v.id returning * into v;
  return v;
end $$;

create or replace function india_delete_adjustment(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select b.item_id from india_batches b join india_purchases pp on pp.id = b.purchase_id where pp.adjustment_id = p_id
           union select rl.item_id from india_release_lines rl join india_releases rr on rr.id = rl.release_id where rr.adjustment_id = p_id loop
    perform india_assert_item(r.item_id);
  end loop;
  -- give back what this adjustment took out
  for r in select id from india_releases where adjustment_id = p_id loop perform india_unrelease_internal(r.id); end loop;
  if exists (select 1 from india_batches b join india_purchases pp on pp.id = b.purchase_id join india_release_alloc a on a.batch_id = b.id
             where pp.adjustment_id = p_id) then
    raise exception 'Stock added by this adjustment has already been released. Delete those releases first.';
  end if;
  delete from india_purchases where adjustment_id = p_id;
  delete from india_adjustments where id = p_id;
end $$;
revoke execute on function india_save_adjustment(jsonb) from public, anon;
revoke execute on function india_delete_adjustment(bigint) from public, anon;
grant execute on function india_save_adjustment(jsonb) to authenticated;
grant execute on function india_delete_adjustment(bigint) to authenticated;

-- Hidden adjustment inwards cannot be deleted from the purchase screen.
create or replace function india_delete_purchase(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v india_purchases%rowtype; b record;
begin
  select * into v from india_purchases where id = p_id;
  if not found then return; end if;
  if v.adjustment_id is not null then raise exception 'This is part of a stock adjustment — delete the adjustment instead.'; end if;
  perform gst_assert_open(coalesce(v.bill_date, v.purchase_date));
  for b in select item_id from india_batches where purchase_id = p_id loop perform india_assert_item(b.item_id); end loop;
  if exists (select 1 from india_batches bb join india_release_alloc a on a.batch_id = bb.id where bb.purchase_id = p_id) then
    raise exception 'Stock from this purchase has already been released. Delete those releases first.';
  end if;
  delete from india_purchases where id = p_id;
end $$;

-- Ledger: adjustments shown as ADJ_IN / ADJ_OUT with the reason.
create or replace function india_stock_ledger(p_item bigint, p_from date, p_to date)
returns table (seq bigint, tx_date date, doc_no text, kind text, party text, qty_in numeric, qty_out numeric, rate numeric, value numeric, balance numeric)
language sql stable security definer set search_path = public as $$
  with mv as (
    select pp.purchase_date as d, pp.doc_no, case when pp.adjustment_id is null then 'IN' else 'ADJ_IN' end::text as kind,
           case when pp.adjustment_id is null then concat_ws(' · ', pp.supplier, 'Bill ' || pp.bill_no) else pp.supplier end as party,
           b.qty as qin, 0::numeric as qout, b.rate, b.value, pp.created_at as ts
    from india_batches b join india_purchases pp on pp.id = b.purchase_id where b.item_id = p_item
    union all
    select r.release_date, r.doc_no, case when r.adjustment_id is null then 'OUT' else 'ADJ_OUT' end, coalesce(rl.remarks, r.notes), 0, rl.qty,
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
