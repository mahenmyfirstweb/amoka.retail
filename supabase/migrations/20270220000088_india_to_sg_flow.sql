-- 88: One product list from India to Singapore
--  * India Products master = the Sales (SG) products: every product gets an India goods item (linked by product_id),
--    kept in step when products are added / renamed. India keeps its own HSN, GST %, purchase price, min stock.
--  * Commercial invoice "Product pcs": saving makes ONE outward for the invoice with the India product pieces
--    (as much as is in India stock — the rest is reported short) and the stickers.
--  * "Send to SG Star Lucents": the invoice becomes a submitted Stock Intake (SG products, pcs, cost per pc in SGD).
--  * Approving that intake also books the import of goods bill (+ optional import GST permit) in Finance.
--  * Container invoice to Amoka: transfer % per product, remembered on the product (products.transfer_pct).

-- ---------------------------------------------------------------- product link
alter table india_items add column if not exists product_id bigint references products(id) on delete set null;
create unique index if not exists india_items_product_uidx on india_items (product_id) where product_id is not null;
alter table products add column if not exists transfer_pct numeric(7,3);
alter table stock_intakes add column if not exists export_invoice_id bigint references export_invoices(id) on delete set null;
alter table stock_intakes add column if not exists bill_id bigint references sg_bills(id) on delete set null;
alter table stock_intake_lines add column if not exists unit_cost numeric(14,4);   -- SGD per unit (from the commercial invoice)

create or replace function india_link_product(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare p products%rowtype; v_code text;
begin
  select * into p from products where id = p_id;
  if p.id is null then return; end if;
  if exists (select 1 from india_items where product_id = p.id) then
    update india_items set name = p.name, is_active = p.is_active where product_id = p.id and (name is distinct from p.name or is_active is distinct from p.is_active);
    return;
  end if;
  v_code := p.code;
  if exists (select 1 from india_items where code = v_code) then v_code := 'SG-' || p.code; end if;
  insert into india_items (code, name, unit, category, is_active, gst_rate, min_stock, product_id)
  values (v_code, p.name, 'PCS', 'GOODS', p.is_active, 0, 0, p.id);
end $$;
revoke execute on function india_link_product(bigint) from public, anon, authenticated;

create or replace function trg_products_india_link() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform india_link_product(new.id);
  return new;
end $$;
drop trigger if exists products_india_link on products;
create trigger products_india_link after insert or update of name, is_active on products for each row execute function trg_products_india_link();

do $$ declare r record; begin for r in select id from products order by id loop perform india_link_product(r.id); end loop; end $$;

-- ---------------------------------------------------------------- invoice -> India outward (products + stickers)
create or replace function india_sync_invoice_stickers(p_invoice bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare inv export_invoices%rowtype; v india_releases%rowtype; v_doc text; r record; v_lines jsonb := '[]'::jsonb; v_short jsonb := '[]'::jsonb; v_avail numeric;
begin
  if not (can('export_invoice') or can('india_packing') or can('india_stock')) then raise exception 'You do not have permission for invoices' using errcode = '42501'; end if;
  select * into inv from export_invoices where id = p_invoice;
  if inv.id is null then raise exception 'Invoice not found'; end if;
  for r in select id, doc_no from india_releases where export_invoice_id = inv.id order by id loop
    v_doc := coalesce(v_doc, r.doc_no);
    perform india_unrelease_internal(r.id);
  end loop;
  -- pieces per India item: the product (line product_id = India goods item) and its sticker
  for r in
    select x.item_id, sum(x.q) q, i.name, i.category
      from (select nullif(l->>'product_id','')::bigint item_id, coalesce(nullif(l->>'stk_pcs','')::numeric, 0) q from jsonb_array_elements(coalesce(inv.lines, '[]'::jsonb)) l
            union all
            select nullif(l->>'sticker_id','')::bigint, coalesce(nullif(l->>'stk_pcs','')::numeric, 0) from jsonb_array_elements(coalesce(inv.lines, '[]'::jsonb)) l) x
      join india_items i on i.id = x.item_id
     where x.q > 0
     group by x.item_id, i.name, i.category
  loop
    select coalesce(sum(b.remaining_qty), 0) into v_avail from india_batches b join india_purchases pp on pp.id = b.purchase_id
     where b.item_id = r.item_id and pp.purchase_date <= inv.invoice_date;
    if v_avail + 0.0005 < r.q then v_short := v_short || jsonb_build_object('name', r.name, 'category', r.category, 'asked', r.q, 'available', v_avail); end if;
    if least(r.q, v_avail) > 0 then
      v_lines := v_lines || jsonb_build_object('item_id', r.item_id, 'qty', least(r.q, v_avail), 'remarks', 'Invoice ' || inv.invoice_no);
    end if;
  end loop;
  if jsonb_array_length(v_lines) = 0 then return jsonb_build_object('doc_no', null, 'pcs', 0, 'short', v_short); end if;
  v := india_release_internal(jsonb_build_object('release_date', inv.invoice_date, 'doc_no', v_doc,
         'notes', 'Outward for invoice ' || inv.invoice_no, 'lines', v_lines));
  update india_releases set export_invoice_id = inv.id where id = v.id returning * into v;
  return jsonb_build_object('doc_no', v.doc_no, 'id', v.id, 'short', v_short,
    'pcs', (select coalesce(sum(rl.qty), 0) from india_release_lines rl join india_items i on i.id = rl.item_id where rl.release_id = v.id and i.category = 'GOODS'),
    'stickers', (select coalesce(sum(rl.qty), 0) from india_release_lines rl join india_items i on i.id = rl.item_id where rl.release_id = v.id and i.category = 'STICKER'));
end $$;

-- ---------------------------------------------------------------- invoice -> SG Star Lucents stock intake
--  p: { invoice_id, lines: [{ item_id (India goods item), qty (pcs), amount_sgd }] }
create or replace function send_invoice_to_sg(p jsonb) returns stock_intakes
language plpgsql security definer set search_path = public as $$
declare inv export_invoices%rowtype; v stock_intakes%rowtype; r record; i int := 0;
begin
  if not (can('export_invoice') or can('stock_intake')) then raise exception 'You do not have permission to send invoices' using errcode = '42501'; end if;
  select * into inv from export_invoices where id = (p->>'invoice_id')::bigint;
  if inv.id is null then raise exception 'Invoice not found'; end if;
  select * into v from stock_intakes where export_invoice_id = inv.id order by id desc limit 1;
  if v.id is not null and v.status = 'APPROVED' then raise exception 'Invoice % was already received in Singapore (%)', inv.invoice_no, v.intake_no; end if;
  if v.id is null or v.status = 'REJECTED' then
    insert into stock_intakes (intake_no, status, ready_date, shipment_ref, notes, origin, export_invoice_id, submitted_at)
    values (next_doc_no('INTAKE'), 'SUBMITTED', inv.invoice_date, inv.invoice_no, 'From commercial invoice ' || inv.invoice_no, 'India', inv.id, now())
    returning * into v;
  else
    update stock_intakes set status = 'SUBMITTED', ready_date = inv.invoice_date, shipment_ref = inv.invoice_no, submitted_at = now(), updated_at = now()
     where id = v.id returning * into v;
    delete from stock_intake_lines where intake_id = v.id;
  end if;
  for r in
    select it.product_id pid, sum((x->>'qty')::numeric) q, sum(coalesce((x->>'amount_sgd')::numeric, 0)) amt
      from jsonb_array_elements(coalesce(p->'lines','[]')) x join india_items it on it.id = (x->>'item_id')::bigint
     where it.product_id is not null and coalesce((x->>'qty')::numeric, 0) > 0
     group by it.product_id
  loop
    i := i + 1;
    insert into stock_intake_lines (intake_id, line_no, product_id, qty, unit_cost, remarks)
    values (v.id, i, r.pid, r.q, round(r.amt / r.q, 4), 'Invoice ' || inv.invoice_no);
  end loop;
  if i = 0 then raise exception 'No line has a Sales product and Product pcs — nothing to send'; end if;
  return v;
end $$;

-- Invoice deleted: India outward back to stock; a not-yet-received intake is removed with it.
create or replace function india_invoice_stickers_back() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if exists (select 1 from stock_intakes where export_invoice_id = old.id and status = 'APPROVED') then
    raise exception 'Invoice % was already received in Singapore — it cannot be deleted.', old.invoice_no;
  end if;
  delete from stock_intakes where export_invoice_id = old.id and status <> 'APPROVED';
  for r in select id from india_releases where export_invoice_id = old.id loop perform india_unrelease_internal(r.id); end loop;
  return old;
end $$;

-- ---------------------------------------------------------------- approval: + import bill for invoices from India
create or replace function approve_stock_intake(p_id bigint, p jsonb) returns stock_intakes
language plpgsql security definer set search_path = public as $$
declare
  v stock_intakes%rowtype; l jsonb; r stock_intake_lines%rowtype; v_loc bigint; v_add numeric;
  inv export_invoices%rowtype; v_co bigint; v_val numeric; v_bill sg_bills%rowtype; v_gst numeric;
begin
  perform assert_can('stock_intake_approve');
  select * into v from stock_intakes where id = p_id for update;
  if not found then raise exception 'Intake not found'; end if;
  if v.status <> 'SUBMITTED' then raise exception 'Only submitted intakes can be approved (this one is %)', lower(v.status); end if;
  v_loc := coalesce((p->>'location_id')::bigint, app_location(), (select min(id) from locations));
  if coalesce(trim(p->>'container_no'), '') = '' then raise exception 'Enter the container number'; end if;
  if p->>'arrival_date' is null then raise exception 'Enter the arrival date'; end if;

  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    if l->>'id' is not null then
      update stock_intake_lines set
        received_qty = coalesce((l->>'received_qty')::numeric, qty),
        deduct_qty = coalesce((l->>'deduct_qty')::numeric, 0),
        deduct_reason = nullif(trim(l->>'deduct_reason'), '')
      where id = (l->>'id')::bigint and intake_id = p_id;
    else
      insert into stock_intake_lines (intake_id, line_no, product_id, qty, received_qty, deduct_qty, deduct_reason, remarks)
      values (p_id, 999, (l->>'product_id')::bigint, 0, 0, coalesce((l->>'deduct_qty')::numeric, 0),
              coalesce(nullif(trim(l->>'deduct_reason'), ''), 'Customs sample'), 'Added at approval');
    end if;
  end loop;

  for r in select * from stock_intake_lines where intake_id = p_id order by line_no, id loop
    v_add := coalesce(r.received_qty, r.qty) - r.deduct_qty;
    update stock_intake_lines set added_qty = v_add where id = r.id;
    if v_add <> 0 then
      perform move_stock(r.product_id, v_loc, v_add, 'INTAKE', v.intake_no,
        concat_ws(' · ', 'Container ' || (p->>'container_no'), 'Lot ' || nullif(p->>'lot_no', ''),
                  case when r.deduct_qty > 0 then format('less %s %s', r.deduct_qty, coalesce(r.deduct_reason, 'deducted')) end));
    end if;
    if coalesce(r.unit_cost, 0) > 0 then update products set import_cost = r.unit_cost where id = r.product_id; end if;
  end loop;

  update stock_intakes set status = 'APPROVED', location_id = v_loc, container_no = trim(p->>'container_no'),
         origin = coalesce(nullif(trim(p->>'origin'), ''), origin),
         arrival_date = (p->>'arrival_date')::date, lot_no = nullif(trim(p->>'lot_no'), ''),
         review_note = p->>'review_note', approved_by = auth.uid(), approved_at = now(), updated_at = now()
   where id = p_id returning * into v;

  -- Goods from a commercial invoice: import of goods bill (value as invoiced) + import GST from the permit (optional)
  if v.export_invoice_id is not null and v.bill_id is null then
    select * into inv from export_invoices where id = v.export_invoice_id;
    select company_id into v_co from locations where id = v_loc;
    v_val := round((select coalesce(sum(qty * coalesce(unit_cost, 0)), 0) from stock_intake_lines where intake_id = p_id), 2);
    if v_co is not null and v_val > 0 then
      insert into sg_bills (company_id, bill_no, bill_date, kind, supplier_name, amount, gst_code, notes)
      values (v_co, inv.invoice_no, (p->>'arrival_date')::date, 'IMPORT_GOODS', inv.exporter_name, v_val, 'OP',
              'Commercial invoice ' || inv.invoice_no || ' · container ' || trim(p->>'container_no') || ' · ' || v.intake_no)
      returning * into v_bill;
      update stock_intakes set bill_id = v_bill.id where id = p_id returning * into v;
      v_gst := coalesce(nullif(p->>'import_gst','')::numeric, 0);
      if v_gst > 0 then
        insert into sg_bills (company_id, bill_no, bill_date, kind, supplier_name, amount, gst_code, gst_amount, permit_no, notes)
        values (v_co, nullif(trim(p->>'permit_no'), ''), (p->>'arrival_date')::date, 'IMPORT_GST', 'Singapore Customs',
                coalesce(nullif(p->>'permit_value','')::numeric, v_val), 'IM', v_gst, nullif(trim(p->>'permit_no'), ''),
                'Import GST · invoice ' || inv.invoice_no || ' · ' || v.intake_no);
      end if;
    end if;
  end if;
  return v;
end $$;

-- ---------------------------------------------------------------- container invoice: % per product (remembered)
create or replace function invoice_container_to_company(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s companies%rowtype; b companies%rowtype; v_cust bigint; v_sup bigint; v_lines jsonb := '[]'::jsonb; l jsonb;
  v_margin numeric := coalesce(nullif(p->>'margin_pct','')::numeric, 0); v_pct numeric; v_price numeric; v_sale sales_docs%rowtype; v_grn purchase_docs%rowtype;
  v_buyer_loc bigint; v_intake stock_intakes%rowtype;
begin
  perform assert_can('sales_invoice');
  perform assert_can('purchase');
  select * into s from companies where id = (p->>'seller_company_id')::bigint;
  select * into b from companies where id = (p->>'buyer_company_id')::bigint;
  if s.id is null or b.id is null or s.id = b.id then raise exception 'Choose the selling and the buying company'; end if;
  if s.default_location_id is null then raise exception '% has no warehouse location', s.name; end if;
  v_buyer_loc := coalesce(nullif(p->>'buyer_location_id','')::bigint, b.default_location_id);
  if v_buyer_loc is null then raise exception '% has no warehouse location', b.name; end if;
  if nullif(p->>'intake_id','') is not null then
    select * into v_intake from stock_intakes where id = (p->>'intake_id')::bigint for update;
    if v_intake.sold_invoice_id is not null and exists (select 1 from sales_docs where id = v_intake.sold_invoice_id and status <> 'VOID') then
      raise exception 'This container is already invoiced';
    end if;
  end if;
  select id into v_cust from customers where code = b.code;
  if v_cust is null then
    insert into customers (code, name, address, phone, tax_reg_no) values (b.code, b.name, b.address, b.phone, b.gst_reg_no) returning id into v_cust;
  end if;
  select id into v_sup from suppliers where code = s.code;
  if v_sup is null then
    insert into suppliers (code, name, address, phone, tax_reg_no) values (s.code, s.name, s.address, s.phone, s.gst_reg_no) returning id into v_sup;
  end if;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    continue when coalesce((l->>'qty')::numeric, 0) <= 0;
    v_pct := coalesce(nullif(l->>'pct','')::numeric, v_margin);
    v_price := round(coalesce((l->>'cost')::numeric, 0) * (1 + v_pct / 100), 2);
    v_lines := v_lines || jsonb_build_object('product_id', l->'product_id', 'qty', (l->>'qty')::numeric, 'price', v_price);
    update products set import_cost = case when coalesce((l->>'cost')::numeric, 0) > 0 then (l->>'cost')::numeric else import_cost end,
                        transfer_pct = case when nullif(l->>'pct','') is not null then (l->>'pct')::numeric else transfer_pct end
     where id = (l->>'product_id')::bigint;
  end loop;
  if jsonb_array_length(v_lines) = 0 then raise exception 'Nothing to invoice'; end if;
  v_sale := create_sales_doc(jsonb_build_object('type', 'INVOICE', 'customer_id', v_cust, 'location_id', s.default_location_id,
              'doc_date', coalesce(nullif(p->>'invoice_date',''), now()::text), 'ref_no', v_intake.intake_no,
              'notes', coalesce(nullif(p->>'notes',''), 'Container ' || coalesce(v_intake.container_no, v_intake.intake_no, '')), 'lines', v_lines), false, null);
  v_grn := create_purchase_doc(jsonb_build_object('type', 'GRN', 'supplier_id', v_sup, 'location_id', v_buyer_loc, 'ref_no', v_sale.doc_no,
              'doc_date', v_sale.doc_date, 'notes', 'From ' || s.name || ' invoice ' || v_sale.doc_no, 'update_cost', true,
              'lines', (select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'qty', x.qty,
                         'price', round(x.line_total * (case when (select sum(line_total) from sales_lines where doc_id = v_sale.id) > 0
                                    then v_sale.subtotal / (select sum(line_total) from sales_lines where doc_id = v_sale.id) else 1 end) / x.qty, 4)))
                        from sales_lines x where x.doc_id = v_sale.id)));
  update purchase_docs set subtotal = v_sale.subtotal, tax = v_sale.tax, total = v_sale.total, linked_sale_id = v_sale.id
   where id = v_grn.id returning * into v_grn;
  update sales_docs set linked_purchase_id = v_grn.id where id = v_sale.id returning * into v_sale;
  if v_intake.id is not null then update stock_intakes set sold_invoice_id = v_sale.id where id = v_intake.id; end if;
  return jsonb_build_object('sale', to_jsonb(v_sale), 'grn', to_jsonb(v_grn));
end $$;

revoke execute on function send_invoice_to_sg(jsonb) from public, anon;
grant execute on function send_invoice_to_sg(jsonb) to authenticated;

notify pgrst, 'reload schema';
