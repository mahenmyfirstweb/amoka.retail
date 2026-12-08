-- =====================================================================
-- amoka.retail ERP & POS  |  47 - Dashboard and reports per company
--   Amoka Trading and Star Lucents Pte Ltd each see only their own invoices, receipts and stock:
--   dashboard, sales report, debtors / creditors ageing, customer statement, customer outstanding.
--   New optional parameter p_company (null = all companies, as before).
-- Run once in Supabase SQL Editor (after 46).
-- =====================================================================

drop function if exists dashboard_summary(bigint);
drop function if exists report_sales(date, date, text, bigint);
drop function if exists report_aging(text);
drop function if exists customer_statement(bigint, date, date);
drop function if exists report_customer_outstanding(date, uuid, bigint);

create or replace function dashboard_summary(p_location bigint default null, p_company bigint default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := current_date;
  v_week date := date_trunc('week', current_date)::date;
  v_month date := date_trunc('month', current_date)::date;
begin
  if not is_active_user() then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'sales', (select jsonb_build_object(
        'today', coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_today), 0),
        'week',  coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_week), 0),
        'month', coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_month), 0),
        'today_count', count(*) filter (where doc_date >= v_today and type = 'INVOICE'),
        'month_count', count(*) filter (where doc_date >= v_month and type = 'INVOICE'))
      from sales_docs where type in ('INVOICE','RETURN') and status <> 'VOID' and doc_date >= least(v_week, v_month)
        and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)),
    'purchase_month', (select coalesce(sum(total), 0) from purchase_docs
        where type = 'GRN' and status <> 'VOID' and doc_date >= v_month and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)),
    'receivable', (select jsonb_build_object(
        'total', coalesce(sum(total - paid - credited), 0),
        'overdue', coalesce(sum(total - paid - credited) filter (where due_date < v_today), 0))
      from sales_docs where type = 'INVOICE' and status <> 'VOID' and total - paid - credited > 0
        and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)),
    'payable', (select coalesce(sum(total - paid - credited), 0) from purchase_docs
        where type = 'GRN' and status <> 'VOID' and total - paid - credited > 0 and (p_company is null or company_id = p_company)),
    'open_orders', (select count(*) from sales_docs where type = 'ORDER' and status = 'OPEN'
        and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)),
    'low_stock', (select coalesce(jsonb_agg(x), '[]') from (
        select p.id, p.code, p.name, p.min_stock, coalesce(sum(s.qty), 0) as qty
        from products p left join stocks s on s.product_id = p.id and (p_location is null or s.location_id = p_location)
          and (p_company is null or s.location_id in (select id from locations where company_id = p_company))
        where p.is_active and p.track_stock
        group by p.id having coalesce(sum(s.qty), 0) <= p.min_stock
        order by coalesce(sum(s.qty), 0) - p.min_stock limit 10) x),
    'sales_by_day', (select coalesce(jsonb_agg(jsonb_build_object('date', d::date, 'total', coalesce(t.total, 0)) order by d), '[]')
        from generate_series(v_today - 29, v_today, interval '1 day') d
        left join (select doc_date::date as day, sum(total) as total from sales_docs
                    where type = 'INVOICE' and status <> 'VOID' and doc_date >= v_today - 29
                      and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)
                    group by 1) t on t.day = d::date),
    'top_products', (select coalesce(jsonb_agg(x), '[]') from (
        select l.product_id, max(l.description) as name, sum(l.qty) as qty, sum(l.line_total) as amount
        from sales_lines l join sales_docs d on d.id = l.doc_id
        where d.type = 'INVOICE' and d.status <> 'VOID' and d.doc_date >= v_month
          and (p_location is null or d.location_id = p_location) and (p_company is null or d.company_id = p_company)
        group by l.product_id order by sum(l.line_total) desc limit 8) x),
    'top_salesmen', (select coalesce(jsonb_agg(x), '[]') from (
        select pr.full_name as name, count(*) as count, sum(d.total) as amount
        from sales_docs d join profiles pr on pr.id = d.user_id
        where d.type = 'INVOICE' and d.status <> 'VOID' and d.doc_date >= v_month and (p_company is null or d.company_id = p_company)
        group by pr.full_name order by sum(d.total) desc limit 8) x)
  );
end $$;

create or replace function report_sales(p_from date, p_to date, p_group text default 'day', p_location bigint default null, p_company bigint default null)
returns table (key text, label text, qty numeric, amount numeric, cost numeric, profit numeric, invoices bigint)
language sql stable security definer set search_path = public as $$
  with lines as (
    select d.id as doc_id, d.type, d.doc_date, d.customer_id, d.user_id, l.product_id,
           case when d.type = 'RETURN' then -1 else 1 end as s,
           l.qty, l.cost,
           -- line amount after doc discount, excluding tax
           l.line_total * case when d.subtotal + d.discount = 0 then 1
                               else (d.total - d.tax) / nullif((select sum(line_total) from sales_lines where doc_id = d.id), 0) end as amt
    from sales_docs d join sales_lines l on l.doc_id = d.id
    where is_active_user() and d.type in ('INVOICE','RETURN') and d.status <> 'VOID'
      and d.doc_date::date between p_from and p_to and (p_location is null or d.location_id = p_location) and (p_company is null or d.company_id = p_company)
  )
  select k.key, k.label, round(sum(s * qty), 3), round(sum(s * amt), 2), round(sum(s * qty * cost), 2),
         round(sum(s * amt) - sum(s * qty * cost), 2),
         count(distinct doc_id) filter (where type = 'INVOICE')
  from lines
  cross join lateral (
    select case p_group
             when 'product'  then product_id::text
             when 'customer' then coalesce(customer_id::text, '0')
             when 'salesman' then user_id::text
             when 'category' then coalesce((select category_id::text from products where id = product_id), '0')
             else to_char(doc_date, 'YYYY-MM-DD') end as key,
           case p_group
             when 'product'  then (select code || ' - ' || name from products where id = product_id)
             when 'customer' then coalesce((select name from customers where id = customer_id), 'Walk-in')
             when 'salesman' then (select full_name from profiles where id = user_id)
             when 'category' then coalesce((select c.name from products p join categories c on c.id = p.category_id where p.id = product_id), 'Uncategorised')
             else to_char(doc_date, 'YYYY-MM-DD') end as label
  ) k
  group by k.key, k.label
  order by case when p_group = 'day' then k.key end, sum(s * amt) desc
$$;

create or replace function report_aging(p_kind text default 'CUSTOMER', p_company bigint default null)
returns table (party_id bigint, name text, current_amt numeric, d30 numeric, d60 numeric, d90 numeric, over90 numeric, total numeric)
language sql stable security definer set search_path = public as $$
  with open_docs as (
    select d.customer_id as pid, c.name, coalesce(d.due_date, d.doc_date::date) as due, d.total - d.paid - d.credited as amt
    from sales_docs d join customers c on c.id = d.customer_id
    where p_kind = 'CUSTOMER' and d.type = 'INVOICE' and d.status <> 'VOID' and d.total - d.paid - d.credited > 0.004
      and (p_company is null or d.company_id = p_company)
    union all
    select d.supplier_id, s.name, coalesce(d.due_date, d.doc_date::date), d.total - d.paid - d.credited
    from purchase_docs d join suppliers s on s.id = d.supplier_id
    where p_kind = 'SUPPLIER' and d.type = 'GRN' and d.status <> 'VOID' and d.total - d.paid - d.credited > 0.004
      and (p_company is null or d.company_id = p_company)
  )
  select pid, name,
         sum(amt) filter (where current_date - due <= 0),
         sum(amt) filter (where current_date - due between 1 and 30),
         sum(amt) filter (where current_date - due between 31 and 60),
         sum(amt) filter (where current_date - due between 61 and 90),
         sum(amt) filter (where current_date - due > 90),
         sum(amt)
  from open_docs where is_active_user()
  group by pid, name order by sum(amt) desc
$$;

create or replace function customer_statement(p_customer bigint, p_from date, p_to date, p_company bigint default null)
returns table (tx_date timestamptz, doc_no text, kind text, debit numeric, credit numeric, balance numeric)
language sql stable security definer set search_path = public as $$
  with opening as (
    select coalesce(sum(case when type = 'INVOICE' then total else -total end), 0)
         - coalesce((select sum(amount) from receipts where customer_id = p_customer and status = 'ACTIVE' and receipt_date::date < p_from and (p_company is null or company_id = p_company)), 0) as bal
    from sales_docs where customer_id = p_customer and type in ('INVOICE','RETURN') and status <> 'VOID' and doc_date::date < p_from and (p_company is null or company_id = p_company)
  ), tx as (
    select doc_date as tx_date, doc_no, type as kind,
           case when type = 'INVOICE' then total else 0 end as debit,
           case when type = 'RETURN' then total else 0 end as credit
    from sales_docs where customer_id = p_customer and type in ('INVOICE','RETURN') and status <> 'VOID'
      and doc_date::date between p_from and p_to and (p_company is null or company_id = p_company)
    union all
    select receipt_date, receipt_no, 'RECEIPT', 0, amount from receipts
    where customer_id = p_customer and status = 'ACTIVE' and receipt_date::date between p_from and p_to and (p_company is null or company_id = p_company)
  )
  select null::timestamptz, 'OPENING', 'OPENING', null::numeric, null::numeric, bal from opening where is_active_user()
  union all
  select tx_date, doc_no, kind, debit, credit,
         (select bal from opening) + sum(debit - credit) over (order by tx_date, doc_no)
  from tx where is_active_user()
$$;

create or replace function report_customer_outstanding(p_as_of date default current_date, p_salesman uuid default null, p_area bigint default null, p_company bigint default null)
returns table (customer_id bigint, code text, name text, phone text, area text, salesman text,
               invoiced numeric, returned numeric, received numeric, balance numeric, overdue numeric, oldest_due date)
language sql stable security definer set search_path = public as $$
  with inv as (
    select customer_id,
           sum(total) filter (where type = 'INVOICE') as invoiced,
           sum(total) filter (where type = 'RETURN') as returned
    from sales_docs
    where type in ('INVOICE','RETURN') and status <> 'VOID' and customer_id is not null and doc_date::date <= p_as_of and (p_company is null or company_id = p_company)
    group by customer_id
  ), rec as (
    select customer_id, sum(amount) as received from receipts
    where status = 'ACTIVE' and customer_id is not null and receipt_date::date <= p_as_of and (p_company is null or company_id = p_company) group by customer_id
  ), due as (
    select customer_id, sum(total - paid - credited) as overdue, min(due_date) as oldest_due
    from sales_docs
    where type = 'INVOICE' and status <> 'VOID' and total - paid - credited > 0.004 and due_date < p_as_of and (p_company is null or company_id = p_company)
    group by customer_id
  )
  select c.id, c.code, c.name, c.phone, a.name, pr.full_name,
         coalesce(inv.invoiced, 0), coalesce(inv.returned, 0), coalesce(rec.received, 0),
         coalesce(inv.invoiced, 0) - coalesce(inv.returned, 0) - coalesce(rec.received, 0),
         coalesce(due.overdue, 0), due.oldest_due
  from customers c
  left join inv on inv.customer_id = c.id
  left join rec on rec.customer_id = c.id
  left join due on due.customer_id = c.id
  left join areas a on a.id = c.area_id
  left join profiles pr on pr.id = c.salesman_id
  where is_active_user()
    and (p_salesman is null or c.salesman_id = p_salesman)
    and (p_area is null or c.area_id = p_area)
    and abs(coalesce(inv.invoiced, 0) - coalesce(inv.returned, 0) - coalesce(rec.received, 0)) > 0.004
  order by 10 desc
$$;

do $do$
declare f text;
begin
  foreach f in array array['dashboard_summary(bigint, bigint)', 'report_sales(date, date, text, bigint, bigint)', 'report_aging(text, bigint)',
                           'customer_statement(bigint, date, date, bigint)', 'report_customer_outstanding(date, uuid, bigint, bigint)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $do$;

notify pgrst, 'reload schema';
