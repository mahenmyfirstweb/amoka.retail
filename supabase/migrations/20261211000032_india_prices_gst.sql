-- =====================================================================
-- amoka.retail ERP & POS  |  32 - Product purchase / selling price with CGST, SGST, IGST
--   india_items : purchase_price + purchase_cgst/sgst/igst %, sell_price + sell_cgst/sgst/igst %
--   Purchase (inward) lines keep CGST / SGST / IGST rate and amount.
--   Saving an inward updates the product's purchase price & GST % (latest purchase = new master value).
-- Run once in Supabase SQL Editor (after 30 and 31).
-- =====================================================================

alter table india_items
  add column if not exists purchase_price numeric(14,4) not null default 0,
  add column if not exists purchase_cgst  numeric(5,2)  not null default 0,
  add column if not exists purchase_sgst  numeric(5,2)  not null default 0,
  add column if not exists purchase_igst  numeric(5,2)  not null default 0,
  add column if not exists sell_price     numeric(14,4) not null default 0,
  add column if not exists sell_cgst      numeric(5,2)  not null default 0,
  add column if not exists sell_sgst      numeric(5,2)  not null default 0,
  add column if not exists sell_igst      numeric(5,2)  not null default 0;

-- Existing items: the old single GST % becomes CGST + SGST (half each) for purchase.
update india_items set purchase_cgst = gst_rate / 2, purchase_sgst = gst_rate / 2
 where gst_rate > 0 and purchase_cgst = 0 and purchase_sgst = 0 and purchase_igst = 0;
-- Latest purchase rate as the starting purchase price.
update india_items i set purchase_price = x.rate
  from (select distinct on (b.item_id) b.item_id, b.rate
          from india_batches b join india_purchases p on p.id = b.purchase_id
         order by b.item_id, p.purchase_date desc, b.id desc) x
 where x.item_id = i.id and i.purchase_price = 0 and x.rate > 0;

alter table india_batches
  add column if not exists cgst_rate   numeric(5,2)  not null default 0,
  add column if not exists sgst_rate   numeric(5,2)  not null default 0,
  add column if not exists igst_rate   numeric(5,2)  not null default 0,
  add column if not exists cgst_amount numeric(16,2) not null default 0,
  add column if not exists sgst_amount numeric(16,2) not null default 0,
  add column if not exists igst_amount numeric(16,2) not null default 0;
alter table india_purchases
  add column if not exists cgst_amount numeric(16,2) not null default 0,
  add column if not exists sgst_amount numeric(16,2) not null default 0,
  add column if not exists igst_amount numeric(16,2) not null default 0;

/**
 * p: {purchase_date, supplier, bill_no, notes,
 *     lines:[{item_id, qty, rate? | value?, cgst_rate?, sgst_rate?, igst_rate?  (or old gst_rate = CGST+SGST)}]}
 * Price is optional (rate per unit OR total value). The product's purchase price / GST % are updated to this entry.
 */
create or replace function india_save_purchase(p jsonb) returns india_purchases
language plpgsql security definer set search_path = public as $$
declare
  v india_purchases%rowtype; l jsonb; i int := 0; v_qty numeric; v_rate numeric; v_val numeric;
  v_c numeric; v_s numeric; v_g numeric; v_ca numeric; v_sa numeric; v_ga numeric; v_item bigint; v_split boolean;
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
    v_item := (l->>'item_id')::bigint;
    if not exists (select 1 from india_items where id = v_item) then raise exception 'Select the item on every line'; end if;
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
    -- Latest purchase becomes the product's purchase price (only when a price was given);
    -- GST % too when this entry gave CGST / SGST / IGST (the sticker / cover register does not).
    if v_rate > 0 and v_split then
      update india_items set purchase_price = v_rate, purchase_cgst = v_c, purchase_sgst = v_s, purchase_igst = v_g,
                             gst_rate = v_c + v_s + v_g
       where id = v_item;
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

notify pgrst, 'reload schema';
