-- =====================================================================
-- amoka.retail ERP & POS  |  41 - Customer tax invoices (Star Lucents Pte Ltd: LCL cargo, freight, delivery ...)
--   Free-text invoice lines with a GST code per line (ST 9% / ZR zero-rated / ES exempt / NT not taxable),
--   own customers with Customer ID and terms, advance / later payments, print in the company's format.
--   Every invoice and payment posts straight to the company's ledger (sales, GST output tax, debtors, bank)
--   and is counted in GST F5 (box 1 / 2 / 3 / 6 / 13), Profit & Loss and the debtors ageing.
-- Run once in Supabase SQL Editor (after 40).
-- =====================================================================

insert into role_permissions (area, role) values
  ('sg_invoices', 'ADMIN'), ('sg_invoices', 'ACCOUNTS'), ('sg_invoices', 'FINANCE'),
  ('sg_invoices_edit', 'ADMIN'), ('sg_invoices_edit', 'ACCOUNTS'), ('sg_invoices_edit', 'FINANCE'),
  ('sg_invoices_delete', 'ADMIN')
on conflict do nothing;

-- ---------------------------------------------------------------- company print details
alter table companies add column if not exists signature_url  text;   -- stamp + signature image (data URL, uploaded in Finance Settings)
alter table companies add column if not exists signatory_name text;
-- address, phone, email, bank, PayNow, signatory and signature are typed in Finance Settings (kept out of the code)

-- invoice number prefix per company: STAR/INV-15082026 (prefix + date; -2, -3 ... for more on the same day)
alter table sg_settings add column if not exists inv_prefix text not null default 'INV-';
insert into sg_settings (company_id) select id from companies on conflict do nothing;
update sg_settings s set inv_prefix = 'STAR/INV-' from companies c where c.id = s.company_id and c.code = 'SLPTE' and s.inv_prefix = 'INV-';

-- income account for these invoices
create or replace function sg_seed_service_income() returns void
language sql security definer set search_path = public as $$
  insert into sg_accounts (company_id, code, name, type, sub_type)
  select id, '4200', 'Freight, cargo & delivery income', 'INCOME', 'SERVICE_INCOME' from companies
  on conflict (company_id, code) do nothing
$$;
select sg_seed_service_income();

-- ---------------------------------------------------------------- tables
create table if not exists sg_customers (
  id          bigint generated always as identity primary key,
  company_id  bigint not null references companies(id),
  code        text not null,                 -- Customer ID printed on the invoice (e.g. 156)
  name        text not null,
  address     text,
  phone       text,
  email       text,
  terms_days  int not null default 45 check (terms_days >= 0),
  is_active   boolean not null default true,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (company_id, code)
);

create table if not exists sg_invoices (
  id            bigint generated always as identity primary key,
  company_id    bigint not null references companies(id),
  invoice_no    text not null,
  inv_date      date not null default current_date,
  customer_id   bigint not null references sg_customers(id),
  cust_code     text, cust_name text, cust_address text, cust_phone text, cust_email text,   -- as printed
  terms_days    int not null default 45,
  due_date      date,
  subject       text,                          -- e.g. LCL From Madurai to Singapore
  cargo         text,                          -- e.g. Garments
  container_no  text,
  notes         text,
  gst_rate      numeric(5,2) not null default 9,
  subtotal      numeric(16,2) not null default 0,
  gst           numeric(16,2) not null default 0,
  total         numeric(16,2) not null default 0,
  paid          numeric(16,2) not null default 0,
  status        text not null default 'ACTIVE' check (status in ('ACTIVE','VOID')),
  void_reason   text,
  created_by    uuid default auth.uid(),
  created_by_name text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (company_id, invoice_no)
);
create index if not exists sg_invoices_date_idx on sg_invoices (company_id, inv_date desc);

create table if not exists sg_invoice_lines (
  id          bigint generated always as identity primary key,
  invoice_id  bigint not null references sg_invoices(id) on delete cascade,
  line_no     int not null,
  description text not null,                   -- may have a second line, e.g. "(One and half Pallet charges - $600)"
  tax_code    text not null default 'ST' check (tax_code in ('ST','ZR','ES','NT')),
  amount      numeric(16,2) not null default 0,
  account_id  bigint references sg_accounts(id) -- income account (default 4200)
);
create index if not exists sg_invoice_lines_inv_idx on sg_invoice_lines (invoice_id);

create table if not exists sg_invoice_payments (
  id          bigint generated always as identity primary key,
  invoice_id  bigint not null references sg_invoices(id),
  pay_date    date not null default current_date,
  amount      numeric(16,2) not null check (amount > 0),
  account_id  bigint not null references sg_accounts(id),   -- bank / cash account received into
  reference   text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists sg_invoice_payments_inv_idx on sg_invoice_payments (invoice_id);

-- ---------------------------------------------------------------- ledger posting
/** Post (or remove) the journal of one invoice: Dr debtors / Cr income per account / Cr GST output tax. */
create or replace function sg_post_invoice(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v sg_invoices%rowtype; lines jsonb;
begin
  select * into v from sg_invoices where id = p_id;
  if v.id is null then return; end if;
  if v.status = 'VOID' then
    delete from sg_journals where company_id = v.company_id and source = 'SINV' and source_id = v.id;
    return;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('acc', acc, 'cr', amt, 'memo', 'Income')), '[]'::jsonb) into lines
    from (select coalesce(account_id, sg_acc(v.company_id, 'SERVICE_INCOME'), sg_acc(v.company_id, 'SALES')) acc, sum(amount) amt
            from sg_invoice_lines where invoice_id = v.id group by 1) x;
  lines := lines || jsonb_build_array(
    jsonb_build_object('acc', sg_acc(v.company_id, 'AR'), 'dr', v.total, 'party_type', 'SGCUST', 'party_id', v.customer_id),
    jsonb_build_object('acc', sg_acc(v.company_id, 'GST_OUTPUT'), 'cr', v.gst));
  perform sg_write_journal(v.company_id, 'SINV', v.id, v.inv_date, v.invoice_no, v.subject,
                           'Customer invoice · ' || coalesce(v.cust_name, ''), md5(v.total::text || v.inv_date), lines);
end $$;

create or replace function sg_post_invoice_payment(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare p sg_invoice_payments%rowtype; v sg_invoices%rowtype;
begin
  select * into p from sg_invoice_payments where id = p_id;
  select * into v from sg_invoices where id = p.invoice_id;
  perform sg_write_journal(v.company_id, 'SIPAY', p.id, p.pay_date, v.invoice_no, p.reference,
    'Payment received · ' || coalesce(v.cust_name, ''), md5(p.amount::text || p.pay_date), jsonb_build_array(
      jsonb_build_object('acc', p.account_id, 'dr', p.amount),
      jsonb_build_object('acc', sg_acc(v.company_id, 'AR'), 'cr', p.amount, 'party_type', 'SGCUST', 'party_id', v.customer_id)));
end $$;

-- ---------------------------------------------------------------- functions used by the portal
/** Next invoice number for a company and date: prefix + DDMMYYYY, then -2, -3 ... */
create or replace function sg_next_invoice_no(p_company bigint, p_date date) returns text
language plpgsql stable security definer set search_path = public as $$
declare base text; n int := 1;
begin
  select coalesce(inv_prefix, 'INV-') || to_char(p_date, 'DDMMYYYY') into base from sg_settings where company_id = p_company;
  base := coalesce(base, 'INV-' || to_char(p_date, 'DDMMYYYY'));
  if not exists (select 1 from sg_invoices where company_id = p_company and invoice_no = base) then return base; end if;
  loop
    n := n + 1;
    exit when not exists (select 1 from sg_invoices where company_id = p_company and invoice_no = base || '-' || n);
  end loop;
  return base || '-' || n;
end $$;

/**
 * Create or change an invoice.
 * p: {id?, company_id, invoice_no?, inv_date, customer_id, terms_days?, subject, cargo, container_no, notes,
 *     lines: [{description, tax_code, amount, account_id?}]}
 */
create or replace function sg_save_invoice(p jsonb) returns sg_invoices
language plpgsql security definer set search_path = public as $$
declare
  v sg_invoices%rowtype; o sg_invoices%rowtype; c sg_customers%rowtype; co companies%rowtype;
  v_date date := coalesce(nullif(p->>'inv_date','')::date, (now() at time zone 'Asia/Singapore')::date);
  v_no text := nullif(trim(coalesce(p->>'invoice_no','')), '');
  v_terms int; v_rate numeric; v_sub numeric; v_st numeric; v_gst numeric; l jsonb; i int := 0;
begin
  if nullif(p->>'id','') is null then perform assert_can('sg_invoices');
  else
    perform assert_can('sg_invoices_edit');
    select * into o from sg_invoices where id = (p->>'id')::bigint for update;
    if o.id is null then raise exception 'Invoice not found'; end if;
    if o.status = 'VOID' then raise exception 'This invoice is deleted (void) and cannot be changed'; end if;
    if sg_period_locked(o.company_id, o.inv_date) then raise exception 'GST quarter of % is locked (F5 filed)', to_char(o.inv_date, 'DD/MM/YYYY'); end if;
  end if;
  select * into co from companies where id = coalesce(o.company_id, (p->>'company_id')::bigint);
  if co.id is null then raise exception 'Choose the company'; end if;
  if sg_period_locked(co.id, v_date) then raise exception 'GST quarter of % is locked (F5 filed)', to_char(v_date, 'DD/MM/YYYY'); end if;
  select * into c from sg_customers where id = (p->>'customer_id')::bigint and company_id = co.id;
  if c.id is null then raise exception 'Choose the customer'; end if;
  if jsonb_array_length(coalesce(p->'lines', '[]')) = 0 then raise exception 'Add at least one line'; end if;
  for l in select * from jsonb_array_elements(p->'lines') loop
    if trim(coalesce(l->>'description','')) = '' then raise exception 'Every line needs a description'; end if;
    if coalesce(l->>'tax_code','ST') not in ('ST','ZR','ES','NT') then raise exception 'Unknown tax code %', l->>'tax_code'; end if;
  end loop;

  v_terms := coalesce(nullif(p->>'terms_days','')::int, c.terms_days);
  v_rate  := case when co.gst_registered then coalesce(o.gst_rate, co.tax_rate, 9) else 0 end;
  select round(coalesce(sum(coalesce(nullif(x->>'amount','')::numeric, 0)), 0), 2),
         round(coalesce(sum(coalesce(nullif(x->>'amount','')::numeric, 0)) filter (where coalesce(x->>'tax_code','ST') = 'ST'), 0), 2)
    into v_sub, v_st from jsonb_array_elements(p->'lines') x;
  v_gst := round(v_st * v_rate / 100, 2);
  if o.id is not null and v_sub + v_gst < o.paid then
    raise exception 'New total % is less than the % already received', v_sub + v_gst, o.paid;
  end if;

  if o.id is null then
    v_no := coalesce(v_no, sg_next_invoice_no(co.id, v_date));
    if exists (select 1 from sg_invoices where company_id = co.id and invoice_no = v_no) then raise exception 'Invoice number % is already used', v_no; end if;
    insert into sg_invoices (company_id, invoice_no, inv_date, customer_id, terms_days, gst_rate, created_by_name)
    values (co.id, v_no, v_date, c.id, v_terms, v_rate, (select full_name from profiles where id = auth.uid()))
    returning * into v;
  else
    v_no := coalesce(v_no, o.invoice_no);
    if v_no <> o.invoice_no and exists (select 1 from sg_invoices where company_id = co.id and invoice_no = v_no) then
      raise exception 'Invoice number % is already used', v_no;
    end if;
    v := o;
  end if;

  update sg_invoices set
    invoice_no = v_no, inv_date = v_date, customer_id = c.id,
    cust_code = c.code, cust_name = c.name, cust_address = c.address, cust_phone = c.phone, cust_email = c.email,
    terms_days = v_terms, due_date = v_date + v_terms,
    subject = nullif(p->>'subject',''), cargo = nullif(p->>'cargo',''), container_no = nullif(p->>'container_no',''), notes = nullif(p->>'notes',''),
    subtotal = v_sub, gst = v_gst, total = v_sub + v_gst, updated_at = now()
  where id = v.id returning * into v;

  delete from sg_invoice_lines where invoice_id = v.id;
  for l in select * from jsonb_array_elements(p->'lines') loop
    i := i + 1;
    insert into sg_invoice_lines (invoice_id, line_no, description, tax_code, amount, account_id)
    values (v.id, i, trim(l->>'description'), coalesce(l->>'tax_code','ST'), round(coalesce(nullif(l->>'amount','')::numeric, 0), 2),
            (select id from sg_accounts where id = nullif(l->>'account_id','')::bigint and company_id = co.id and type = 'INCOME'));
  end loop;
  perform sg_post_invoice(v.id);
  return v;
end $$;

/** Delete (void) an invoice. Payments must be removed first. */
create or replace function sg_void_invoice(p_id bigint, p_reason text default null) returns sg_invoices
language plpgsql security definer set search_path = public as $$
declare v sg_invoices%rowtype;
begin
  perform assert_can('sg_invoices_delete');
  select * into v from sg_invoices where id = p_id for update;
  if v.id is null then raise exception 'Invoice not found'; end if;
  if v.status = 'VOID' then return v; end if;
  if sg_period_locked(v.company_id, v.inv_date) then raise exception 'GST quarter is locked (F5 filed)'; end if;
  if exists (select 1 from sg_invoice_payments where invoice_id = v.id) then raise exception 'Remove the payments of this invoice first'; end if;
  update sg_invoices set status = 'VOID', void_reason = nullif(p_reason, ''), updated_at = now() where id = v.id returning * into v;
  perform sg_post_invoice(v.id);
  return v;
end $$;

/** Record a payment received. p: {invoice_id, pay_date, amount, account_id, reference} */
create or replace function sg_add_invoice_payment(p jsonb) returns sg_invoice_payments
language plpgsql security definer set search_path = public as $$
declare v sg_invoices%rowtype; r sg_invoice_payments%rowtype; amt numeric := round(coalesce(nullif(p->>'amount','')::numeric, 0), 2);
  d date := coalesce(nullif(p->>'pay_date','')::date, (now() at time zone 'Asia/Singapore')::date);
begin
  perform assert_can('sg_invoices');
  select * into v from sg_invoices where id = (p->>'invoice_id')::bigint for update;
  if v.id is null or v.status = 'VOID' then raise exception 'Invoice not found'; end if;
  if amt <= 0 then raise exception 'Enter the amount received'; end if;
  if amt > v.total - v.paid + 0.004 then raise exception 'Amount is more than the balance (%)', v.total - v.paid; end if;
  if sg_period_locked(v.company_id, d) then raise exception 'GST quarter is locked (F5 filed)'; end if;
  if not exists (select 1 from sg_accounts where id = (p->>'account_id')::bigint and company_id = v.company_id and sub_type in ('BANK','CASH')) then
    raise exception 'Choose the bank / cash account';
  end if;
  insert into sg_invoice_payments (invoice_id, pay_date, amount, account_id, reference)
  values (v.id, d, amt, (p->>'account_id')::bigint, nullif(p->>'reference','')) returning * into r;
  update sg_invoices set paid = paid + amt where id = v.id;
  perform sg_post_invoice_payment(r.id);
  return r;
end $$;

create or replace function sg_delete_invoice_payment(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r sg_invoice_payments%rowtype; v sg_invoices%rowtype;
begin
  perform assert_can('sg_invoices_delete');
  select * into r from sg_invoice_payments where id = p_id;
  if r.id is null then return; end if;
  select * into v from sg_invoices where id = r.invoice_id for update;
  if sg_period_locked(v.company_id, r.pay_date) then raise exception 'GST quarter is locked (F5 filed)'; end if;
  delete from sg_journals where company_id = v.company_id and source = 'SIPAY' and source_id = r.id;
  delete from sg_invoice_payments where id = r.id;
  update sg_invoices set paid = greatest(0, paid - r.amount) where id = v.id;
end $$;

-- ---------------------------------------------------------------- GST F5: these invoices included
create or replace function sg_gst_f5(p_company bigint, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = public as $$
  with s as (
    select case when d.type = 'RETURN' then -1 else 1 end as sg, d.total - d.tax as net, d.tax,
           coalesce((select sum(line_total) from sales_lines where doc_id = d.id), 0) as gross,
           coalesce((select sum(line_total) from sales_lines where doc_id = d.id and tax_rate = 0), 0) as zr_gross, d.discount
    from sales_docs d
    where d.company_id = p_company and d.type in ('INVOICE','RETURN') and d.status <> 'VOID'
      and (d.doc_date at time zone 'Asia/Singapore')::date between p_from and p_to
  ), sv as (
    select sg, net, tax, case when gross > 0 then round(zr_gross * (gross - discount) / gross, 2) else 0 end as zr from s
  ), ci as (   -- customer invoices (sg_invoices) by tax code
    select coalesce(sum(l.amount) filter (where l.tax_code = 'ST'), 0) as st,
           coalesce(sum(l.amount) filter (where l.tax_code = 'ZR'), 0) as zr,
           coalesce(sum(l.amount) filter (where l.tax_code = 'ES'), 0) as es,
           coalesce(sum(l.amount) filter (where l.tax_code = 'NT'), 0) as nt,
           (select coalesce(sum(gst), 0) from sg_invoices where company_id = p_company and status = 'ACTIVE' and inv_date between p_from and p_to) as gst,
           (select count(*) from sg_invoices where company_id = p_company and status = 'ACTIVE' and inv_date between p_from and p_to) as n
    from sg_invoice_lines l join sg_invoices i on i.id = l.invoice_id
    where i.company_id = p_company and i.status = 'ACTIVE' and i.inv_date between p_from and p_to
  ), pu as (
    select case when x.type = 'RETURN' then -1 else 1 end as sg, x.total - x.tax as net, x.tax
    from purchase_docs x
    where x.company_id = p_company and x.type in ('GRN','RETURN') and x.status <> 'VOID'
      and (x.doc_date at time zone 'Asia/Singapore')::date between p_from and p_to
  ), bi as (
    select * from sg_bills where company_id = p_company and bill_date between p_from and p_to
  ), oi as (   -- other income in the ledger (customer invoices are counted above)
    select coalesce(sum(l.credit - l.debit), 0) as v
    from sg_journal_lines l join sg_journals j on j.id = l.journal_id join sg_accounts a on a.id = l.account_id
    where j.company_id = p_company and j.jdate between p_from and p_to and a.type = 'INCOME' and a.sub_type is distinct from 'SALES'
      and j.source <> 'SINV'
  ), b as (
    select
      coalesce((select sum(sg * (net - zr)) from sv), 0) + (select st from ci) as box1,
      coalesce((select sum(sg * zr) from sv), 0) + (select zr from ci) as box2,
      (select es from ci) as box3,
      coalesce((select sum(sg * net) from pu where tax <> 0), 0)
        + coalesce((select sum(amount) from bi where kind = 'EXPENSE' and gst_code in ('TX','ZP')), 0)
        + coalesce((select sum(amount) from bi where kind = 'IMPORT_GST'), 0) as box5,
      coalesce((select sum(sg * tax) from sv), 0) + (select gst from ci) as box6,
      coalesce((select sum(sg * tax) from pu), 0)
        + coalesce((select sum(gst_amount) from bi where gst_code in ('TX','IM')), 0) as box7,
      (select v from oi) + (select nt from ci) as other_income,
      (select count(*) from sv) as sales_docs, (select count(*) from pu) as purchase_docs, (select count(*) from bi) as bills,
      (select n from ci) as customer_invoices
  )
  select case when can('sg_accounts') then jsonb_build_object(
    'box1', round(box1, 2), 'box2', round(box2, 2), 'box3', round(box3, 2), 'box4', round(box1 + box2 + box3, 2),
    'box5', round(box5, 2), 'box6', round(box6, 2), 'box7', round(box7, 2), 'box8', round(box6 - box7, 2),
    'box13', round(box1 + box2 + box3 + other_income, 2),
    'sales_docs', sales_docs, 'purchase_docs', purchase_docs, 'bills', bills, 'customer_invoices', customer_invoices) end
  from b
$$;

-- ---------------------------------------------------------------- security
alter table sg_customers enable row level security;
alter table sg_invoices enable row level security;
alter table sg_invoice_lines enable row level security;
alter table sg_invoice_payments enable row level security;
drop policy if exists "sgc_read" on sg_customers;
drop policy if exists "sgc_add" on sg_customers;
drop policy if exists "sgc_edit" on sg_customers;
drop policy if exists "sgc_del" on sg_customers;
drop policy if exists "sgi_read" on sg_invoices;
drop policy if exists "sgil_read" on sg_invoice_lines;
drop policy if exists "sgip_read" on sg_invoice_payments;
create policy "sgc_read" on sg_customers for select to authenticated using (can('sg_invoices') or can('sg_accounts'));
create policy "sgc_add"  on sg_customers for insert to authenticated with check (can('sg_invoices'));
create policy "sgc_edit" on sg_customers for update to authenticated using (can('sg_invoices_edit')) with check (can('sg_invoices_edit'));
create policy "sgc_del"  on sg_customers for delete to authenticated using (can('sg_invoices_delete'));
create policy "sgi_read"  on sg_invoices         for select to authenticated using (can('sg_invoices') or can('sg_accounts'));
create policy "sgil_read" on sg_invoice_lines    for select to authenticated using (can('sg_invoices') or can('sg_accounts'));
create policy "sgip_read" on sg_invoice_payments for select to authenticated using (can('sg_invoices') or can('sg_accounts'));
grant select, insert, update, delete on sg_customers to authenticated;
grant select on sg_invoices, sg_invoice_lines, sg_invoice_payments to authenticated;

revoke execute on function sg_post_invoice(bigint) from public, anon, authenticated;
revoke execute on function sg_post_invoice_payment(bigint) from public, anon, authenticated;
revoke execute on function sg_seed_service_income() from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['sg_next_invoice_no(bigint, date)','sg_save_invoice(jsonb)','sg_void_invoice(bigint, text)',
                           'sg_add_invoice_payment(jsonb)','sg_delete_invoice_payment(bigint)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
