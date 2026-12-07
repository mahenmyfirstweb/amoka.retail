-- =====================================================================
-- amoka.retail ERP & POS  |  38 - Add / Edit / Delete permissions for invoices, receipts and customers
--   Admin decides per role (User Roles & Permissions):
--     sales_invoice  = add invoice        sales_invoice_edit  = edit invoice     sales_invoice_delete = delete (void) invoice
--     receipts       = add receipt        receipts_edit       = edit receipt     receipts_delete      = delete (void) receipt
--     customers      = add customer       customers_edit      = edit customer    customers_delete     = delete customer
--   Defaults: edit invoice / receipt and delete customer = ADMIN only; delete invoice / receipt = the roles that had
--   "Void documents"; edit customer = the roles that had "Customers" except salesman and cashier.
--   Salesmen can add, but cannot edit or delete, until Admin ticks it.
-- Run once in Supabase SQL Editor.
-- =====================================================================

insert into role_permissions (area, role) values ('sales_invoice_edit', 'ADMIN'), ('receipts_edit', 'ADMIN'), ('customers_delete', 'ADMIN')
on conflict do nothing;
insert into role_permissions (area, role) select 'sales_invoice_delete', role from role_permissions where area = 'void_docs' on conflict do nothing;
insert into role_permissions (area, role) select 'receipts_delete', role from role_permissions where area = 'void_docs' on conflict do nothing;
insert into role_permissions (area, role) select 'customers_edit', role from role_permissions where area = 'customers' and role not in ('SALESMAN','CASHIER')
on conflict do nothing;
insert into role_permissions (area, role) values ('customers_edit', 'ADMIN') on conflict do nothing;

-- ---------------------------------------------------------------- customers
drop policy if exists "update_perm" on customers;
create policy "update_perm" on customers for update to authenticated using (can('customers_edit')) with check (can('customers_edit'));

/** Delete a customer that has no documents; otherwise ask to set it inactive. */
create or replace function delete_customer(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  perform assert_can('customers_delete');
  select name into v_name from customers where id = p_id;
  if v_name is null then raise exception 'Customer not found'; end if;
  if exists (select 1 from sales_docs where customer_id = p_id) or exists (select 1 from receipts where customer_id = p_id) then
    raise exception '% has invoices / receipts and cannot be deleted. Untick "Active" to hide it instead.', v_name;
  end if;
  begin
    delete from customer_prices where customer_id = p_id;
    delete from customers where id = p_id;
  exception when foreign_key_violation then
    raise exception '% is used in other records and cannot be deleted. Untick "Active" to hide it instead.', v_name;
  end;
end $$;

-- ---------------------------------------------------------------- invoices: edit
/**
 * Quotes / orders: as before (open ones, by their area). Invoices: needs "sales_invoice_edit".
 * An invoice can be edited while it has no payments, returns or linked documents; stock is moved back for the old
 * lines and out again for the new ones.
 */
create or replace function update_sales_doc(p_id bigint, p jsonb) returns sales_docs
language plpgsql security definer set search_path = public as $$
declare v_doc sales_docs%rowtype; v_calc jsonb; v_comp companies%rowtype; l record; v_children text;
begin
  select * into v_doc from sales_docs where id = p_id for update;
  if not found then raise exception 'Document not found'; end if;
  if v_doc.type = 'INVOICE' then
    perform assert_can('sales_invoice_edit');
    if v_doc.status = 'VOID' then raise exception 'This invoice is void'; end if;
    if v_doc.paid > 0 or v_doc.credited > 0 then
      raise exception 'This invoice has payments or returns. Delete (void) those first, then edit the invoice.';
    end if;
    select string_agg(doc_no, ', ') into v_children from sales_docs where source_id = p_id and status <> 'VOID';
    if v_children is not null then raise exception 'Linked documents exist: %', v_children; end if;
    if v_doc.linked_purchase_id is not null then
      raise exception 'This is a group-company container invoice. Delete (void) it and invoice the container again.';
    end if;
    if v_doc.company_id is not null and sg_period_locked(v_doc.company_id, (v_doc.doc_date at time zone 'Asia/Singapore')::date) then
      raise exception 'The GST quarter of this invoice is locked (F5 filed).';
    end if;
  else
    perform assert_can(sales_area(v_doc.type));
    if v_doc.type not in ('QUOTE','ORDER') or v_doc.status <> 'OPEN' then
      raise exception 'Only open quotes, open orders and invoices can be edited';
    end if;
    if app_role() = 'SALESMAN' and v_doc.user_id <> auth.uid() then raise exception 'Not your document'; end if;
  end if;

  select c.* into v_comp from companies c where c.id = v_doc.company_id;
  if v_comp.id is null or v_comp.is_default then
    v_calc := calc_doc(p->'lines', (p->>'discount')::numeric, (select tax_inclusive from settings where id = 1));
  else
    v_calc := calc_doc(p->'lines', (p->>'discount')::numeric, v_comp.tax_inclusive, case when v_comp.gst_registered then v_comp.tax_rate else 0 end);
  end if;

  if v_doc.type = 'INVOICE' then     -- old lines back into stock
    for l in select product_id, qty from sales_lines where doc_id = p_id loop
      perform move_stock(l.product_id, v_doc.location_id, l.qty, 'SALE_EDIT', v_doc.doc_no, 'Invoice edited - old line');
    end loop;
  end if;

  delete from sales_lines where doc_id = p_id;
  insert into sales_lines (doc_id, line_no, product_id, description, qty, price, discount, tax_rate, line_total, cost)
  select p_id, x.line_no, x.product_id, x.description, x.qty, x.price, x.discount, x.tax_rate, x.line_total, x.cost
  from jsonb_to_recordset(v_calc->'lines') as x(line_no int, product_id bigint, description text, qty numeric,
       price numeric, discount numeric, tax_rate numeric, line_total numeric, cost numeric);

  if v_doc.type = 'INVOICE' then     -- new lines out of stock
    for l in select product_id, qty from sales_lines where doc_id = p_id loop
      perform move_stock(l.product_id, v_doc.location_id, -l.qty, 'SALE_EDIT', v_doc.doc_no, 'Invoice edited - new line');
    end loop;
  end if;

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

-- ---------------------------------------------------------------- invoices: delete (void)
create or replace function void_sales_doc(p_id bigint, p_reason text default null) returns sales_docs
language plpgsql security definer set search_path = public as $$
declare v_doc sales_docs%rowtype; v_src sales_docs%rowtype; v_children text; v_sign int; l record; a record; v_has_alloc boolean;
begin
  select * into v_doc from sales_docs where id = p_id for update;
  if not found then raise exception 'Document not found'; end if;
  perform assert_can(case when v_doc.type = 'INVOICE' then 'sales_invoice_delete' else 'void_docs' end);
  if v_doc.status = 'VOID' then raise exception 'Already void'; end if;
  select string_agg(doc_no, ', ') into v_children from sales_docs where source_id = p_id and status <> 'VOID';
  if v_children is not null then raise exception 'Void the linked documents first: %', v_children; end if;
  if v_doc.type = 'INVOICE' and (v_doc.paid > 0 or v_doc.credited > 0) then
    raise exception 'This invoice has payments or returns. Void those first.';
  end if;

  -- Stock: invoices put stock back; returns take it out again (unless it was written off).
  v_sign := case when v_doc.type = 'INVOICE' then 1
                 when v_doc.type = 'RETURN' and v_doc.restock then -1
                 else 0 end;
  if v_sign <> 0 then
    for l in select product_id, qty from sales_lines where doc_id = p_id loop
      perform move_stock(l.product_id, v_doc.location_id, v_sign * l.qty, 'VOID', v_doc.doc_no, p_reason);
    end loop;
  end if;

  v_has_alloc := exists (select 1 from return_allocations where return_id = p_id);
  if v_has_alloc then
    for a in select doc_id, amount from return_allocations where return_id = p_id loop
      update sales_docs set credited = greatest(credited - a.amount, 0), updated_at = now() where id = a.doc_id;
    end loop;
    delete from return_allocations where return_id = p_id;
  end if;

  if v_doc.source_id is not null then
    select * into v_src from sales_docs where id = v_doc.source_id for update;
    if v_src.status = 'CONVERTED' then update sales_docs set status = 'OPEN' where id = v_src.id; end if;
    if v_doc.type = 'RETURN' and v_src.type = 'INVOICE' and not v_has_alloc then
      update sales_docs set credited = greatest(credited - v_doc.total, 0) where id = v_src.id;
    end if;
  end if;

  update sales_docs set status = 'VOID', void_reason = p_reason, updated_at = now() where id = p_id returning * into v_doc;
  return v_doc;
end $$;

-- ---------------------------------------------------------------- receipts: edit / delete
/** p: {receipt_date?, paymode_id, bank_id?, amount, reference?, cheque_no?, cheque_date?, notes?, allocations:[{doc_id, amount}]} */
create or replace function update_receipt(p_id bigint, p jsonb) returns receipts
language plpgsql security definer set search_path = public as $$
declare v_r receipts%rowtype; a record; x jsonb; v_inv sales_docs%rowtype; v_amount numeric := round((p->>'amount')::numeric, 2); v_alloc numeric;
begin
  perform assert_can('receipts_edit');
  select * into v_r from receipts where id = p_id for update;
  if not found then raise exception 'Receipt not found'; end if;
  if v_r.status <> 'ACTIVE' then raise exception 'This receipt is void'; end if;
  if coalesce(v_amount, 0) <= 0 then raise exception 'Amount must be more than 0'; end if;
  if v_r.company_id is not null and (sg_period_locked(v_r.company_id, (v_r.receipt_date at time zone 'Asia/Singapore')::date)
     or sg_period_locked(v_r.company_id, (coalesce((p->>'receipt_date')::timestamptz, v_r.receipt_date) at time zone 'Asia/Singapore')::date)) then
    raise exception 'The GST quarter of this receipt is locked (F5 filed).';
  end if;
  select coalesce(sum((y->>'amount')::numeric), 0) into v_alloc from jsonb_array_elements(coalesce(p->'allocations','[]')) y;
  if v_alloc - v_amount > 0.004 then raise exception 'Allocated amount is more than the receipt amount'; end if;

  -- undo the old allocations
  for a in select doc_id, amount from receipt_allocations where receipt_id = p_id loop
    update sales_docs set paid = greatest(paid - a.amount, 0), updated_at = now() where id = a.doc_id;
  end loop;
  delete from receipt_allocations where receipt_id = p_id;

  -- apply the new ones
  for x in select * from jsonb_array_elements(coalesce(p->'allocations','[]')) loop
    continue when coalesce((x->>'amount')::numeric, 0) <= 0;
    select * into v_inv from sales_docs where id = (x->>'doc_id')::bigint for update;
    if not found or v_inv.type <> 'INVOICE' or v_inv.status = 'VOID' then raise exception 'Can only allocate to active invoices'; end if;
    if v_inv.customer_id is distinct from v_r.customer_id then raise exception '% belongs to another customer', v_inv.doc_no; end if;
    if (x->>'amount')::numeric - (v_inv.total - v_inv.paid - v_inv.credited) > 0.004 then
      raise exception '% outstanding is only %', v_inv.doc_no, v_inv.total - v_inv.paid - v_inv.credited;
    end if;
    update sales_docs set paid = paid + round((x->>'amount')::numeric, 2), updated_at = now() where id = v_inv.id;
    insert into receipt_allocations (receipt_id, doc_id, amount) values (p_id, v_inv.id, round((x->>'amount')::numeric, 2));
  end loop;

  update receipts set
    receipt_date = coalesce((p->>'receipt_date')::timestamptz, receipt_date),
    paymode_id = coalesce((p->>'paymode_id')::bigint, paymode_id),
    bank_id = (p->>'bank_id')::bigint,
    amount = v_amount,
    reference = p->>'reference', cheque_no = p->>'cheque_no', cheque_date = (p->>'cheque_date')::date, notes = p->>'notes'
  where id = p_id returning * into v_r;
  return v_r;
end $$;

create or replace function void_receipt(p_id bigint) returns receipts
language plpgsql security definer set search_path = public as $$
declare v_r receipts%rowtype; a record;
begin
  perform assert_can('receipts_delete');
  select * into v_r from receipts where id = p_id for update;
  if not found then raise exception 'Receipt not found'; end if;
  if v_r.status = 'VOID' then raise exception 'Already void'; end if;
  for a in select doc_id, amount from receipt_allocations where receipt_id = p_id loop
    update sales_docs set paid = greatest(paid - a.amount, 0), updated_at = now() where id = a.doc_id;
  end loop;
  update receipts set status = 'VOID' where id = p_id returning * into v_r;
  return v_r;
end $$;

revoke execute on function delete_customer(bigint) from public, anon;
revoke execute on function update_receipt(bigint, jsonb) from public, anon;
grant execute on function delete_customer(bigint) to authenticated;
grant execute on function update_receipt(bigint, jsonb) to authenticated;
grant execute on function update_sales_doc(bigint, jsonb) to authenticated;
grant execute on function void_sales_doc(bigint, text) to authenticated;
grant execute on function void_receipt(bigint) to authenticated;

notify pgrst, 'reload schema';
