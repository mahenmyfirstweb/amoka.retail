-- 85: Dashboard money only for users with sales access; store keeper / prices hidden get low stock only.
create or replace function dashboard_summary(p_location bigint DEFAULT NULL::bigint, p_company bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_today date := current_date;
  v_week date := date_trunc('week', current_date)::date;
  v_month date := date_trunc('month', current_date)::date;
  v_year date := date_trunc('year', current_date)::date;
begin
  if not is_active_user() then raise exception 'Not allowed'; end if;
  -- no sales access (or prices hidden, e.g. store keeper): stock only, no money
  if not (upper(coalesce((select role from profiles where id = auth.uid()), '')) = 'ADMIN'
          or ((can('sales_invoice') or can('sales_order') or can('sales_quote') or can('receipts') or can('reports') or can('pos') or can('mobile_app') or can('sg_accounts') or can('sg_invoices'))
              and not can('hide_prices'))) then
    return jsonb_build_object(
    'low_stock', (select coalesce(jsonb_agg(x), '[]') from (
        select p.id, p.code, p.name, p.min_stock, coalesce(sum(s.qty), 0) as qty
        from products p left join stocks s on s.product_id = p.id and (p_location is null or s.location_id = p_location)
          and (p_company is null or s.location_id in (select id from locations where company_id = p_company))
        where p.is_active and p.track_stock
        group by p.id having coalesce(sum(s.qty), 0) <= p.min_stock
        order by coalesce(sum(s.qty), 0) - p.min_stock limit 10) x));
  end if;
  return jsonb_build_object(
    'sales', (select jsonb_build_object(
        'today', coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_today), 0),
        'week',  coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_week), 0),
        'month', coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_month), 0),
        'today_count', count(*) filter (where doc_date >= v_today and type = 'INVOICE'),
        'month_count', count(*) filter (where doc_date >= v_month and type = 'INVOICE'),
        'year',  coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_year), 0),
        'year_count', count(*) filter (where doc_date >= v_year and type = 'INVOICE'))
      from sales_docs where type in ('INVOICE','RETURN') and status <> 'VOID' and doc_date >= least(v_week, v_month, v_year)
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
end $function$;

notify pgrst, 'reload schema';
