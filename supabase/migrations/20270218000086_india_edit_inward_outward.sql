-- 86: Edit India inward (purchase) and outward (release) — products, stickers and packing covers.
--  Inward is changed in place, so stock already released from it stays linked:
--    * quantity can't go below what has already been released from that line;
--    * a line that was (partly) released can't be removed or changed to another item;
--    * a new price updates the cost of releases already made from that line.
--  Outward is put back into stock and released again (oldest purchase first), keeping its doc no.

create or replace function india_edit_purchase(p jsonb) returns india_purchases
language plpgsql security definer set search_path = public as $$
declare
  v india_purchases%rowtype; b india_batches%rowtype; l jsonb; i int := 0;
  v_qty numeric; v_rate numeric; v_val numeric; v_used numeric; v_item bigint; v_bid bigint; v_split boolean;
  v_c numeric; v_s numeric; v_g numeric; v_ca numeric; v_sa numeric; v_ga numeric;
  v_sup india_suppliers%rowtype; v_bill date; v_date date; v_keep bigint[];
begin
  if not (can('india_stock') or can('india_packing')) then raise exception 'You do not have permission for inward' using errcode = '42501'; end if;
  select * into v from india_purchases where id = (p->>'id')::bigint for update;
  if v.id is null then raise exception 'This inward no longer exists'; end if;
  if v.adjustment_id is not null then raise exception 'This is part of a stock adjustment — edit the adjustment instead.'; end if;
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one item'; end if;
  perform gst_assert_open(coalesce(v.bill_date, v.purchase_date));
  v_date := coalesce(nullif(p->>'purchase_date','')::date, v.purchase_date);
  v_bill := coalesce(nullif(p->>'bill_date','')::date, case when v.bill_date = v.purchase_date then v_date else v.bill_date end, v_date);
  perform gst_assert_open(v_bill);
  if exists (select 1 from india_batches bb join india_release_alloc a on a.batch_id = bb.id join india_release_lines rl on rl.id = a.release_line_id
              join india_releases r on r.id = rl.release_id where bb.purchase_id = v.id and r.release_date < v_date) then
    raise exception 'Stock from this inward was already released before %. Keep the date on or before the first release.', to_char(v_date, 'DD/MM/YYYY');
  end if;
  if nullif(p->>'supplier_id','') is not null then select * into v_sup from india_suppliers where id = (p->>'supplier_id')::bigint; end if;

  update india_purchases set purchase_date = v_date, bill_date = v_bill, supplier_id = v_sup.id,
    supplier = case when p ? 'supplier' or p ? 'supplier_id' then coalesce(v_sup.name, nullif(trim(p->>'supplier'), '')) else supplier end,
    bill_no = case when p ? 'bill_no' then nullif(trim(p->>'bill_no'), '') else bill_no end,
    notes = case when p ? 'notes' then nullif(trim(p->>'notes'), '') else notes end,
    itc_eligible = coalesce((p->>'itc_eligible')::boolean, itc_eligible)
  where id = v.id;

  -- lines left out of the edit are removed (only if nothing was released from them)
  select coalesce(array_agg((x->>'batch_id')::bigint), '{}') into v_keep from jsonb_array_elements(p->'lines') x where nullif(x->>'batch_id','') is not null;
  for b in select * from india_batches where purchase_id = v.id and not (id = any(v_keep)) loop
    perform india_assert_item(b.item_id);
    if b.remaining_qty < b.qty or exists (select 1 from india_release_alloc where batch_id = b.id) then
      raise exception '% — % already released from this line, it cannot be removed', (select name from india_items where id = b.item_id), b.qty - b.remaining_qty;
    end if;
    delete from india_batches where id = b.id;
  end loop;

  for l in select * from jsonb_array_elements(p->'lines') loop
    v_qty := coalesce((l->>'qty')::numeric, 0);
    v_bid := nullif(l->>'batch_id','')::bigint;
    if v_qty <= 0 then
      if v_bid is not null then raise exception 'Enter the quantity on every line (or remove the line)'; end if;
      continue;
    end if;
    v_item := (l->>'item_id')::bigint;
    perform india_assert_item(v_item);
    i := i + 1;
    if nullif(l->>'rate', '') is null and nullif(l->>'value', '') is not null then
      v_val := round((l->>'value')::numeric, 2); v_rate := round(v_val / v_qty, 4);
    else
      v_rate := round(coalesce(nullif(l->>'rate', '')::numeric, 0), 4); v_val := round(v_qty * v_rate, 2);
    end if;
    v_split := l ? 'cgst_rate' or l ? 'sgst_rate' or l ? 'igst_rate';
    if v_split then
      v_c := coalesce(nullif(l->>'cgst_rate', '')::numeric, 0); v_s := coalesce(nullif(l->>'sgst_rate', '')::numeric, 0); v_g := coalesce(nullif(l->>'igst_rate', '')::numeric, 0);
    else
      v_c := coalesce(nullif(l->>'gst_rate', '')::numeric, 0) / 2; v_s := v_c; v_g := 0;
    end if;
    v_ca := round(v_val * v_c / 100, 2); v_sa := round(v_val * v_s / 100, 2); v_ga := round(v_val * v_g / 100, 2);

    if v_bid is not null then
      select * into b from india_batches where id = v_bid and purchase_id = v.id for update;
      if b.id is null then raise exception 'A line of this inward was changed by someone else — reload and try again'; end if;
      perform india_assert_item(b.item_id);
      v_used := b.qty - b.remaining_qty;
      if b.item_id <> v_item and v_used > 0 then
        raise exception '% — stock from this line was already released, the item cannot be changed', (select name from india_items where id = b.item_id);
      end if;
      if v_qty + 0.0005 < v_used then
        raise exception '% — % already released, the quantity cannot be less than that', (select name from india_items where id = b.item_id), rtrim(rtrim(round(v_used, 3)::text, '0'), '.');
      end if;
      update india_batches set line_no = i, item_id = v_item, qty = v_qty, rate = v_rate, value = v_val, remaining_qty = v_qty - v_used,
        gst_rate = v_c + v_s + v_g, gst_amount = v_ca + v_sa + v_ga, total = v_val + v_ca + v_sa + v_ga,
        cgst_rate = v_c, sgst_rate = v_s, igst_rate = v_g, cgst_amount = v_ca, sgst_amount = v_sa, igst_amount = v_ga
      where id = b.id;
      if b.rate is distinct from v_rate and v_used > 0 then   -- cost of releases already made from this line
        update india_release_alloc set rate = v_rate where batch_id = b.id;
        update india_release_lines rl set value = round((select coalesce(sum(a.qty * a.rate), 0) from india_release_alloc a where a.release_line_id = rl.id), 2)
          where rl.id in (select release_line_id from india_release_alloc where batch_id = b.id);
        update india_releases r set value = (select coalesce(sum(value), 0) from india_release_lines where release_id = r.id)
          where r.id in (select rl.release_id from india_release_lines rl join india_release_alloc a on a.release_line_id = rl.id where a.batch_id = b.id);
      end if;
    else
      insert into india_batches (purchase_id, line_no, item_id, qty, rate, value, gst_rate, gst_amount, total, remaining_qty,
                                 cgst_rate, sgst_rate, igst_rate, cgst_amount, sgst_amount, igst_amount)
      values (v.id, i, v_item, v_qty, v_rate, v_val, v_c + v_s + v_g, v_ca + v_sa + v_ga, v_val + v_ca + v_sa + v_ga, v_qty,
              v_c, v_s, v_g, v_ca, v_sa, v_ga);
    end if;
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

create or replace function india_edit_release(p jsonb) returns india_releases
language plpgsql security definer set search_path = public as $$
declare o india_releases%rowtype; v india_releases%rowtype; r record; l jsonb;
begin
  select * into o from india_releases where id = (p->>'id')::bigint for update;
  if o.id is null then raise exception 'This outward no longer exists'; end if;
  if exists (select 1 from india_sales where release_id = o.id) then raise exception 'This stock was released by a sales invoice — change the invoice instead.'; end if;
  if o.adjustment_id is not null then raise exception 'This is part of a stock adjustment — edit the adjustment instead.'; end if;
  for r in select item_id from india_release_lines where release_id = o.id loop perform india_assert_item(r.item_id); end loop;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    if coalesce((l->>'qty')::numeric, 0) > 0 then perform india_assert_item((l->>'item_id')::bigint); end if;
  end loop;
  perform india_unrelease_internal(o.id);                                   -- stock back
  v := india_release_internal((p - 'id') || jsonb_build_object('doc_no', o.doc_no));  -- release again (FIFO), same doc no
  update india_releases set created_by = o.created_by, created_at = o.created_at where id = v.id returning * into v;
  return v;
end $$;

do $$
declare f text;
begin
  foreach f in array array['india_edit_purchase(jsonb)', 'india_edit_release(jsonb)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
