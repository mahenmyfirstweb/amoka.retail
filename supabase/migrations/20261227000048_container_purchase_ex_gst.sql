-- =====================================================================
-- amoka.retail ERP & POS  |  48 - Container invoice to Amoka: purchase price without GST
--   Star Lucents Pte Ltd invoices a container to Amoka -> Amoka goods receipt (purchase).
--   The purchase lines now carry the price before GST (GST is claimed back as input tax),
--   so Amoka product cost, cost of sales, profit and corporate tax are not overstated by 9%.
--   Totals, GST input tax (F5 box 5 / 7) and the amount owed to Star Lucents are unchanged.
-- Run once in Supabase SQL Editor (after 47).
-- =====================================================================

create or replace function invoice_container_to_company(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s companies%rowtype; b companies%rowtype; v_cust bigint; v_sup bigint; v_lines jsonb := '[]'::jsonb; l jsonb;
  v_margin numeric := coalesce(nullif(p->>'margin_pct','')::numeric, 0); v_price numeric; v_sale sales_docs%rowtype; v_grn purchase_docs%rowtype;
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
  -- buyer as customer of the seller, seller as supplier of the buyer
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
    v_price := round(coalesce((l->>'cost')::numeric, 0) * (1 + v_margin / 100), 2);
    v_lines := v_lines || jsonb_build_object('product_id', l->'product_id', 'qty', (l->>'qty')::numeric, 'price', v_price);
    if coalesce((l->>'cost')::numeric, 0) > 0 then update products set import_cost = (l->>'cost')::numeric where id = (l->>'product_id')::bigint; end if;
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
  -- the buyer owes exactly the seller's invoice total
  update purchase_docs set subtotal = v_sale.subtotal, tax = v_sale.tax, total = v_sale.total, linked_sale_id = v_sale.id
   where id = v_grn.id returning * into v_grn;
  update sales_docs set linked_purchase_id = v_grn.id where id = v_sale.id returning * into v_sale;
  if v_intake.id is not null then update stock_intakes set sold_invoice_id = v_sale.id where id = v_intake.id; end if;
  return jsonb_build_object('sale', to_jsonb(v_sale), 'grn', to_jsonb(v_grn));
end $$;


notify pgrst, 'reload schema';
