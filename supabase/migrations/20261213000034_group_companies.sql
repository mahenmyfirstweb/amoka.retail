-- =====================================================================
-- amoka.retail ERP & POS  |  34 - Group companies in Singapore + container flow
--   STAR LUCENTS (India) exports -> STAR LUCENTS PTE LTD imports into its own warehouse ->
--   sells containers to AMOKA TRADING PTE LTD (cost + margin, 9% GST) -> Amoka sells to shops.
--   Star Lucents Pte Ltd may also sell directly to shops (portal + salesman app).
--   * companies: name, UEN, GST reg / rate / inclusive, logo, bank, document prefix, default location
--   * company on every location / sales / purchase / receipt (taken from the location)
--   * own document numbers per company (e.g. SLIN26-00001) without gaps in Amoka's numbers
--   * invoice_container_to_company(): seller invoice + buyer goods receipt in one step, linked
-- Run once in Supabase SQL Editor (after 33).
-- =====================================================================

create table if not exists companies (
  id                  bigint generated always as identity primary key,
  code                text not null unique,
  name                text not null,
  address             text, phone text, email text, website text,
  reg_no              text,                       -- UEN / Co. Reg. No
  gst_registered      boolean not null default true,
  gst_reg_no          text,
  tax_rate            numeric(5,2) not null default 9,
  tax_inclusive       boolean not null default false,
  show_tax            boolean not null default true,
  logo_url            text,
  bank_name text, bank_account text, bank_branch text, paynow text,
  invoice_terms       text, receipt_footer text,
  doc_prefix          text not null default '',   -- '' = shared numbering (default company)
  default_location_id bigint,
  is_default          boolean not null default false,
  is_active           boolean not null default true,
  created_at          timestamptz not null default now()
);
alter table companies enable row level security;
drop policy if exists "companies_read" on companies;
drop policy if exists "companies_write" on companies;
create policy "companies_read" on companies for select to authenticated using (true);
create policy "companies_write" on companies for all to authenticated using (can('settings')) with check (can('settings'));
grant select, insert, update, delete on companies to authenticated;

-- Amoka = the existing company (its print details stay in Company settings); Star Lucents Pte Ltd = new
insert into companies (code, name, address, phone, reg_no, gst_registered, gst_reg_no, tax_rate, tax_inclusive, show_tax, logo_url, is_default, doc_prefix)
select 'AMOKA', s.company_name, s.address, s.phone, s.reg_no, true, s.tax_reg_no, s.tax_rate, s.tax_inclusive, s.show_tax, s.logo_url, true, ''
  from settings s where s.id = 1
on conflict (code) do nothing;
insert into companies (code, name, address, phone, reg_no, gst_registered, tax_rate, tax_inclusive, show_tax, logo_url, doc_prefix)
values ('SLPTE', 'STAR LUCENTS PTE LTD', E'11 Tuas Bay Close, #08-07/06\nWest Star, Singapore 637463', '+65 8600 3499', '201905220M',
        true, 9, false, true, '/logos/star-lucents.png', 'SL')
on conflict (code) do nothing;

alter table locations add column if not exists company_id bigint references companies(id);
update locations set company_id = (select id from companies where code = 'AMOKA') where company_id is null;
insert into locations (code, name, address, company_id)
values ('SLWH', 'Star Lucents Pte Ltd Warehouse', '11 Tuas Bay Close, #08-07/06, Singapore 637463', (select id from companies where code = 'SLPTE'))
on conflict (code) do nothing;
update companies c set default_location_id = l.id from locations l
 where c.default_location_id is null and l.company_id = c.id and (l.code = 'SLWH' or (c.is_default and l.id = (select min(id) from locations where company_id = c.id)));

-- company on documents (filled from the location)
alter table sales_docs        add column if not exists company_id bigint references companies(id);
alter table purchase_docs     add column if not exists company_id bigint references companies(id);
alter table receipts          add column if not exists company_id bigint references companies(id);
alter table supplier_payments add column if not exists company_id bigint references companies(id);
update sales_docs        set company_id = (select id from companies where is_default) where company_id is null;
update purchase_docs     set company_id = (select id from companies where is_default) where company_id is null;
update receipts          set company_id = (select id from companies where is_default) where company_id is null;
update supplier_payments set company_id = (select id from companies where is_default) where company_id is null;
create index if not exists sales_docs_company_idx on sales_docs (company_id, type, doc_date desc);

alter table sales_docs    add column if not exists linked_purchase_id bigint references purchase_docs(id);
alter table purchase_docs add column if not exists linked_sale_id     bigint references sales_docs(id);
alter table stock_intakes add column if not exists sold_invoice_id    bigint references sales_docs(id);
-- Star Lucents Pte Ltd landed cost per unit (container pricing); Amoka's own cost stays in products.cost_price
alter table products add column if not exists import_cost numeric(14,4) not null default 0;

/**
 * Company + own numbering. The shared number just taken by next_doc_no() is given back
 * (only when it is the last one issued) and the company's own series is used instead.
 */
create or replace function company_doc_number(p_company bigint, p_key text, p_taken text) returns text
language plpgsql security definer set search_path = public as $$
declare c companies%rowtype; v_prefix text; v_no bigint;
begin
  select * into c from companies where id = p_company;
  if c.id is null or c.is_default or coalesce(c.doc_prefix, '') = '' then return p_taken; end if;
  select prefix, next_no into v_prefix, v_no from doc_sequences where key = p_key for update;
  if v_prefix is not null and p_taken = v_prefix || to_char(now() at time zone 'Asia/Singapore', 'YY') || '-' || lpad((v_no - 1)::text, 5, '0') then
    update doc_sequences set next_no = next_no - 1 where key = p_key;
  end if;
  insert into doc_sequences (key, prefix) values (c.code || ':' || p_key, c.doc_prefix || coalesce(v_prefix, p_key)) on conflict (key) do nothing;
  return next_doc_no(c.code || ':' || p_key);
end $$;
revoke execute on function company_doc_number(bigint, text, text) from public, anon, authenticated;

create or replace function trg_company_doc() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.company_id is null then new.company_id := (select company_id from locations where id = new.location_id); end if;
  if new.company_id is null then new.company_id := (select id from companies where is_default); end if;
  new.doc_no := company_doc_number(new.company_id, case when tg_table_name = 'purchase_docs' then 'P_' || new.type else new.type end, new.doc_no);
  return new;
end $$;
create or replace function trg_company_receipt() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.company_id is null then new.company_id := (select company_id from locations where id = new.location_id); end if;
  if new.company_id is null then new.company_id := (select id from companies where is_default); end if;
  new.receipt_no := company_doc_number(new.company_id, 'RECEIPT', new.receipt_no);
  return new;
end $$;
create or replace function trg_company_payment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.company_id is null then new.company_id := (select id from companies where is_default); end if;
  return new;
end $$;
drop trigger if exists sales_docs_company on sales_docs;
create trigger sales_docs_company before insert on sales_docs for each row execute function trg_company_doc();
drop trigger if exists purchase_docs_company on purchase_docs;
create trigger purchase_docs_company before insert on purchase_docs for each row execute function trg_company_doc();
drop trigger if exists receipts_company on receipts;
create trigger receipts_company before insert on receipts for each row execute function trg_company_receipt();
drop trigger if exists supplier_payments_company on supplier_payments;
create trigger supplier_payments_company before insert on supplier_payments for each row execute function trg_company_payment();
revoke execute on function trg_company_doc() from public, anon, authenticated;
revoke execute on function trg_company_receipt() from public, anon, authenticated;
revoke execute on function trg_company_payment() from public, anon, authenticated;

-- ---------- GST per company: calc_doc gets an optional rate (null = old behaviour from Company settings)
drop function if exists calc_doc(jsonb, numeric, boolean);

create or replace function calc_doc(p_lines jsonb, p_discount numeric, p_tax_inclusive boolean, p_rate numeric default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_rate numeric := coalesce(p_rate, (select tax_rate from settings where id = 1));
  v_incl boolean := case when p_rate is not null then coalesce(p_tax_inclusive, false)
                         else coalesce(p_tax_inclusive, false) or coalesce((select tax_inclusive from settings where id = 1), false) end;
  v_lines jsonb := '[]'::jsonb;
  v_gross numeric := 0; v_disc numeric; v_ratio numeric; v_tax numeric := 0; v_net numeric;
  l jsonb; p products%rowtype; v_lt numeric; v_lr numeric; i int := 0;
begin
  if p_lines is null or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one product';
  end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    select * into p from products where id = (l->>'product_id')::bigint;
    if not found then raise exception 'Product % not found', l->>'product_id'; end if;
    if coalesce((l->>'qty')::numeric, 0) <= 0 then raise exception 'Qty must be more than 0 for %', p.name; end if;
    if coalesce((l->>'price')::numeric, 0) < 0 then raise exception 'Price cannot be negative for %', p.name; end if;
    i := i + 1;
    v_lt := round((l->>'qty')::numeric * (l->>'price')::numeric - coalesce((l->>'discount')::numeric, 0), 2);
    v_lr := case when p.taxable then v_rate else 0 end;
    v_gross := v_gross + v_lt;
    v_lines := v_lines || jsonb_build_object(
      'line_no', i, 'product_id', p.id,
      'description', coalesce(nullif(l->>'description', ''), p.name),
      'qty', (l->>'qty')::numeric, 'price', (l->>'price')::numeric,
      'discount', round(coalesce((l->>'discount')::numeric, 0), 2),
      'tax_rate', v_lr, 'line_total', v_lt, 'cost', p.cost_price);
  end loop;

  v_disc := round(least(greatest(coalesce(p_discount, 0), 0), greatest(v_gross, 0)), 2);
  v_ratio := case when v_gross = 0 then 1 else (v_gross - v_disc) / v_gross end;
  select coalesce(sum(case when v_incl
           then (x->>'line_total')::numeric * v_ratio * (x->>'tax_rate')::numeric / (100 + (x->>'tax_rate')::numeric)
           else (x->>'line_total')::numeric * v_ratio * (x->>'tax_rate')::numeric / 100 end), 0)
    into v_tax from jsonb_array_elements(v_lines) x;
  v_tax := round(v_tax, 2);
  v_net := round(v_gross - v_disc, 2);
  return jsonb_build_object(
    'lines', v_lines, 'discount', v_disc, 'tax', v_tax,
    'subtotal', case when v_incl then v_net - v_tax else v_net end,
    'total', case when v_incl then v_net else v_net + v_tax end);
end $$;

-- create_sales_doc: GST of the company that owns the location (Amoka unchanged)
create or replace function create_sales_doc(p jsonb, p_pos boolean default false, p_session bigint default null)
returns sales_docs
language plpgsql security definer set search_path = public as $$
declare
  v_type text := p->>'type';
  v_loc bigint := coalesce((p->>'location_id')::bigint, app_location());
  v_cust bigint := (p->>'customer_id')::bigint;
  v_src sales_docs%rowtype;
  v_customer customers%rowtype;
  v_set settings%rowtype;
  v_calc jsonb; v_doc sales_docs%rowtype; v_no text;
  v_date timestamptz := coalesce((p->>'doc_date')::timestamptz, now());
  v_due date := (p->>'due_date')::date;
  v_sign int; v_mtype text; l jsonb; pay jsonb;
  v_remaining numeric; v_applied numeric; v_credit numeric;
  v_paying numeric; v_cs jsonb; v_comp companies%rowtype;
begin
  if v_type not in ('QUOTE','ORDER','INVOICE','DELIVERY','RETURN') then raise exception 'Invalid document type'; end if;
  perform assert_can(case when p_pos then 'pos' else sales_area(v_type) end);
  if v_loc is null then raise exception 'Select a location'; end if;
  if v_cust is null and not p_pos then raise exception 'Select a customer'; end if;

  -- Mobile offline sync: same client_ref = same document, never duplicated.
  if p->>'client_ref' is not null then
    select * into v_doc from sales_docs where client_ref = p->>'client_ref';
    if found then return v_doc; end if;
  end if;

  if v_cust is not null then
    select * into v_customer from customers where id = v_cust;
    if not found then raise exception 'Customer not found'; end if;
  end if;

  if p->>'source_id' is not null then
    select * into v_src from sales_docs where id = (p->>'source_id')::bigint for update;
    if not found then raise exception 'Source document not found'; end if;
    if v_src.status <> 'OPEN' then raise exception '% is % and cannot be converted', v_src.doc_no, lower(v_src.status); end if;
    if not sales_can_convert(v_src.type, v_type) then raise exception 'Cannot create % from %', v_type, v_src.type; end if;
    if v_src.customer_id is distinct from v_cust then raise exception 'Customer must match the source document'; end if;
  end if;

  select * into v_set from settings where id = 1;
  select c.* into v_comp from companies c join locations l on l.company_id = c.id where l.id = v_loc;
  if v_comp.id is null or v_comp.is_default then
    v_calc := calc_doc(p->'lines', (p->>'discount')::numeric, v_set.tax_inclusive);
  else
    v_calc := calc_doc(p->'lines', (p->>'discount')::numeric, v_comp.tax_inclusive, case when v_comp.gst_registered then v_comp.tax_rate else 0 end);
  end if;
  -- Credit control: only for invoices that are (partly) on credit.
  if v_type = 'INVOICE' and v_cust is not null and not can('credit_override') then
    select coalesce(sum((x->>'amount')::numeric), 0) into v_paying from jsonb_array_elements(coalesce(p->'payments', '[]')) x;
    if (v_calc->>'total')::numeric - v_paying > 0.004 then
      v_cs := customer_credit_status(v_cust, (v_calc->>'total')::numeric - least(v_paying, (v_calc->>'total')::numeric));
      if (v_cs->>'blocked')::boolean then
        raise exception 'CREDIT_BLOCK: %', v_cs->>'message' using errcode = 'P0001';
      end if;
    end if;
  end if;

  if v_due is null and v_type = 'INVOICE' and coalesce(v_customer.terms_days, 0) > 0 then
    v_due := (v_date + make_interval(days => v_customer.terms_days))::date;
  end if;

  v_no := next_doc_no(v_type);
  insert into sales_docs (doc_no, type, doc_date, due_date, customer_id, location_id, user_id, source_id,
                          ref_no, notes, subtotal, discount, tax, total, is_pos, client_ref, signature_url)
  values (v_no, v_type, v_date, v_due, v_cust, v_loc, auth.uid(), v_src.id,
          p->>'ref_no', p->>'notes', (v_calc->>'subtotal')::numeric, (v_calc->>'discount')::numeric,
          (v_calc->>'tax')::numeric, (v_calc->>'total')::numeric, p_pos, p->>'client_ref', p->>'signature_url')
  returning * into v_doc;
  v_no := v_doc.doc_no;   -- company numbering may have changed it

  insert into sales_lines (doc_id, line_no, product_id, description, qty, price, discount, tax_rate, line_total, cost)
  select v_doc.id, x.line_no, x.product_id, x.description, x.qty, x.price, x.discount, x.tax_rate, x.line_total, x.cost
  from jsonb_to_recordset(v_calc->'lines') as x(line_no int, product_id bigint, description text, qty numeric,
       price numeric, discount numeric, tax_rate numeric, line_total numeric, cost numeric);

  -- Stock: invoices take stock out, returns put it back.
  v_sign := case v_type when 'INVOICE' then -1 when 'RETURN' then 1 else 0 end;
  v_mtype := case v_type when 'INVOICE' then 'SALE' else 'SALE_RETURN' end;
  if v_sign <> 0 then
    for l in select * from jsonb_array_elements(v_calc->'lines') loop
      perform move_stock((l->>'product_id')::bigint, v_loc, v_sign * (l->>'qty')::numeric, v_mtype, v_no);
    end loop;
  end if;

  if v_src.id is not null then
    if (v_src.type, v_type) in (('QUOTE','ORDER'),('QUOTE','INVOICE'),('ORDER','INVOICE')) then
      update sales_docs set status = 'CONVERTED', updated_at = now() where id = v_src.id;
    end if;
    if v_src.type = 'INVOICE' and v_type = 'RETURN' then
      v_credit := least(v_doc.total, greatest(v_src.total - v_src.paid - v_src.credited, 0));
      if v_credit > 0 then
        update sales_docs set credited = credited + v_credit, updated_at = now() where id = v_src.id;
      end if;
    end if;
  end if;

  if jsonb_array_length(coalesce(p->'payments', '[]')) > 0 then
    if v_type <> 'INVOICE' then raise exception 'Payments can only be taken on invoices'; end if;
    v_remaining := v_doc.total;
    for pay in select * from jsonb_array_elements(p->'payments') loop
      v_applied := round(least((pay->>'amount')::numeric, v_remaining), 2);
      continue when v_applied <= 0;
      v_remaining := v_remaining - v_applied;
      perform create_receipt(jsonb_build_object(
        'customer_id', v_cust, 'location_id', v_loc, 'paymode_id', pay->'paymode_id', 'amount', v_applied,
        'reference', pay->>'reference', 'cheque_no', pay->>'cheque_no', 'session_id', p_session,
        'allocations', jsonb_build_array(jsonb_build_object('doc_id', v_doc.id, 'amount', v_applied))));
    end loop;
  end if;

  select * into v_doc from sales_docs where id = v_doc.id;
  return v_doc;
end $$;

create or replace function update_sales_doc(p_id bigint, p jsonb) returns sales_docs
language plpgsql security definer set search_path = public as $$
declare v_doc sales_docs%rowtype; v_calc jsonb; v_comp companies%rowtype;
begin
  select * into v_doc from sales_docs where id = p_id for update;
  if not found then raise exception 'Document not found'; end if;
  perform assert_can(sales_area(v_doc.type));
  if v_doc.type not in ('QUOTE','ORDER') or v_doc.status <> 'OPEN' then
    raise exception 'Only open quotes and orders can be edited';
  end if;
  if app_role() = 'SALESMAN' and v_doc.user_id <> auth.uid() then raise exception 'Not your document'; end if;
  select c.* into v_comp from companies c where c.id = v_doc.company_id;
  if v_comp.id is null or v_comp.is_default then
    v_calc := calc_doc(p->'lines', (p->>'discount')::numeric, (select tax_inclusive from settings where id = 1));
  else
    v_calc := calc_doc(p->'lines', (p->>'discount')::numeric, v_comp.tax_inclusive, case when v_comp.gst_registered then v_comp.tax_rate else 0 end);
  end if;
  delete from sales_lines where doc_id = p_id;
  insert into sales_lines (doc_id, line_no, product_id, description, qty, price, discount, tax_rate, line_total, cost)
  select p_id, x.line_no, x.product_id, x.description, x.qty, x.price, x.discount, x.tax_rate, x.line_total, x.cost
  from jsonb_to_recordset(v_calc->'lines') as x(line_no int, product_id bigint, description text, qty numeric,
       price numeric, discount numeric, tax_rate numeric, line_total numeric, cost numeric);
  update sales_docs set
    customer_id = coalesce((p->>'customer_id')::bigint, customer_id),
    doc_date = coalesce((p->>'doc_date')::timestamptz, doc_date),
    due_date = case when p ? 'due_date' then (p->>'due_date')::date else due_date end,
    ref_no = p->>'ref_no', notes = p->>'notes',
    subtotal = (v_calc->>'subtotal')::numeric, discount = (v_calc->>'discount')::numeric,
    tax = (v_calc->>'tax')::numeric, total = (v_calc->>'total')::numeric, updated_at = now()
  where id = p_id returning * into v_doc;
  return v_doc;
end $$;

-- ---------- container sale between group companies (seller invoice + buyer goods receipt)
/**
 * p: {seller_company_id, buyer_company_id, buyer_location_id?, intake_id?, margin_pct, invoice_date?, notes?,
 *     lines:[{product_id, qty, cost}]}      price = cost x (1 + margin %)
 * Seller invoice from the seller's warehouse (its GST), buyer GRN into the buyer's warehouse with the same total.
 */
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
                         'price', round(x.line_total * (case when v_sale.subtotal > 0 then v_sale.total / v_sale.subtotal else 1 end) / x.qty, 2)))
                        from sales_lines x where x.doc_id = v_sale.id)));
  -- the buyer owes exactly the seller's invoice total
  update purchase_docs set subtotal = v_sale.subtotal, tax = v_sale.tax, total = v_sale.total, linked_sale_id = v_sale.id
   where id = v_grn.id returning * into v_grn;
  update sales_docs set linked_purchase_id = v_grn.id where id = v_sale.id returning * into v_sale;
  if v_intake.id is not null then update stock_intakes set sold_invoice_id = v_sale.id where id = v_intake.id; end if;
  return jsonb_build_object('sale', to_jsonb(v_sale), 'grn', to_jsonb(v_grn));
end $$;
revoke execute on function invoice_container_to_company(jsonb) from public, anon;
grant execute on function invoice_container_to_company(jsonb) to authenticated;

-- A group invoice can only be voided after the buyer's goods receipt is voided (stock / payable stay consistent).
create or replace function trg_sales_void_linked() returns trigger
language plpgsql security definer set search_path = public as $$
declare g purchase_docs%rowtype;
begin
  if new.status = 'VOID' and old.status <> 'VOID' and old.linked_purchase_id is not null then
    select * into g from purchase_docs where id = old.linked_purchase_id;
    if g.id is not null and g.status <> 'VOID' then
      raise exception 'Void the goods receipt % in the buying company first.', g.doc_no;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists sales_docs_void_linked on sales_docs;
create trigger sales_docs_void_linked before update on sales_docs for each row execute function trg_sales_void_linked();
revoke execute on function trg_sales_void_linked() from public, anon, authenticated;

-- Exporter / Finance / Operations may read the company list (headers on documents)
notify pgrst, 'reload schema';
