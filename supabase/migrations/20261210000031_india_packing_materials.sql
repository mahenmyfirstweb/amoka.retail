-- =====================================================================
-- amoka.retail ERP & POS  |  31 - India warehouse: stickers & packing covers
--   india_items.category : GOODS | STICKER | COVER
--   sticker / cover details: which product, size, artwork / photo upload, notes
--   Purchase price is optional (enter per piece OR the total); minimum level -> low stock alert.
--   Storage bucket "india-items" for sticker artwork / cover photos.
-- Run once in Supabase SQL Editor (after 30).
-- =====================================================================

alter table india_items add column if not exists category    text not null default 'GOODS';
alter table india_items drop constraint if exists india_items_category_check;
alter table india_items add constraint india_items_category_check check (category in ('GOODS','STICKER','COVER'));
alter table india_items add column if not exists for_product text;     -- which product the sticker / cover is for
alter table india_items add column if not exists size        text;     -- e.g. 10 x 15 cm, 5 kg bag
alter table india_items add column if not exists image_url   text;     -- artwork / photo (storage)
alter table india_items add column if not exists notes       text;

-- Purchase line: price optional — give rate (per unit) OR value (total). Rate is derived from the total.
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
    if nullif(l->>'rate', '') is null and nullif(l->>'value', '') is not null then
      v_val := round((l->>'value')::numeric, 2);
      v_rate := round(v_val / v_qty, 4);
    else
      v_rate := round(coalesce(nullif(l->>'rate', '')::numeric, 0), 4);
      v_val := round(v_qty * v_rate, 2);
    end if;
    v_gr := coalesce(nullif(l->>'gst_rate', '')::numeric, 0);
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

-- Balance now also returns category / product / size / image and a low-stock flag.
drop function if exists india_stock_balance(date);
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
    from india_release_lines rl join india_releases r on r.id = rl.release_id
    where r.release_date <= p_as_of group by rl.item_id
  ), agg as (
    select i.id, i.code, i.name, i.unit, i.hsn, i.min_stock, i.category, i.for_product, i.size, i.image_url,
           coalesce(sum(bt.qty), 0) as purchased,
           coalesce(max(rel.qty), 0) as released,
           coalesce(sum(bt.qty - coalesce(u.qty, 0)), 0) as available,
           round(coalesce(sum((bt.qty - coalesce(u.qty, 0)) * bt.rate), 0), 2) as value,
           max(bt.purchase_date) as last_purchase,
           max(rel.last_date) as last_release,
           (select b2.rate from india_batches b2 join india_purchases p2 on p2.id = b2.purchase_id
             where b2.item_id = i.id and p2.purchase_date <= p_as_of order by p2.purchase_date desc, b2.id desc limit 1) as last_rate
    from india_items i
    left join bt on bt.item_id = i.id
    left join used u on u.batch_id = bt.id
    left join rel on rel.item_id = i.id
    where can('india_stock') and (i.is_active or exists (select 1 from india_batches x where x.item_id = i.id))
    group by i.id
  )
  select id, code, name, unit, hsn, min_stock, purchased, released, available, value, last_purchase, last_release,
         category, for_product, size, image_url, last_rate, (min_stock > 0 and available <= min_stock)
  from agg order by category, name
$$;
revoke execute on function india_stock_balance(date) from public, anon;
grant execute on function india_stock_balance(date) to authenticated;

-- ---------- Artwork / photo storage ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('india-items', 'india-items', true, 10485760, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = true, file_size_limit = 10485760,
  allowed_mime_types = array['image/jpeg','image/png','image/webp','application/pdf'];

drop policy if exists "india items: read" on storage.objects;
create policy "india items: read" on storage.objects for select using (bucket_id = 'india-items');
drop policy if exists "india items: upload" on storage.objects;
create policy "india items: upload" on storage.objects for insert to authenticated with check (bucket_id = 'india-items' and public.can('india_stock'));
drop policy if exists "india items: update" on storage.objects;
create policy "india items: update" on storage.objects for update to authenticated using (bucket_id = 'india-items' and public.can('india_stock'));
drop policy if exists "india items: delete" on storage.objects;
create policy "india items: delete" on storage.objects for delete to authenticated using (bucket_id = 'india-items' and public.can('india_stock'));

notify pgrst, 'reload schema';
