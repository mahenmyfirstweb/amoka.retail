-- 64: sales returns are numbered RDINV26-00001 (easy to tell apart from invoices),
-- and the customer statement lists each return straight under the invoice it was made against.
update doc_sequences set prefix = 'RDINV', next_no = 1
 where key = 'RETURN' and prefix <> 'RDINV';
insert into doc_sequences (key, prefix, next_no) values ('RETURN', 'RDINV', 1) on conflict (key) do nothing;

drop function if exists customer_statement(bigint, date, date, bigint);
create function customer_statement(p_customer bigint, p_from date, p_to date, p_company bigint default null)
returns table (tx_date timestamptz, doc_no text, kind text, debit numeric, credit numeric, balance numeric, against text)
language sql stable security definer set search_path = public as $$
  with opening as (
    select coalesce(sum(case when type = 'INVOICE' then total else -total end), 0)
         - coalesce((select sum(amount) from receipts where customer_id = p_customer and status = 'ACTIVE' and receipt_date::date < p_from and (p_company is null or company_id = p_company)), 0) as bal
    from sales_docs where customer_id = p_customer and type in ('INVOICE','RETURN') and status <> 'VOID' and doc_date::date < p_from and (p_company is null or company_id = p_company)
  ), tx as (
    select d.doc_date as tx_date, d.doc_no, d.type as kind,
           case when d.type = 'INVOICE' then d.total else 0 end as debit,
           case when d.type = 'RETURN' then d.total else 0 end as credit,
           s.doc_no as against,
           -- a return sorts right after its invoice (when that invoice is in the period)
           case when s.id is not null and s.doc_date::date >= p_from then s.doc_date else d.doc_date end as k_date,
           case when s.id is not null and s.doc_date::date >= p_from then s.doc_no else d.doc_no end as k_no,
           case when d.type = 'RETURN' then 1 else 0 end as k_sub
    from sales_docs d
    left join sales_docs s on s.id = d.source_id and d.type = 'RETURN' and s.type = 'INVOICE'
    where d.customer_id = p_customer and d.type in ('INVOICE','RETURN') and d.status <> 'VOID'
      and d.doc_date::date between p_from and p_to and (p_company is null or d.company_id = p_company)
    union all
    select receipt_date, receipt_no, 'RECEIPT', 0, amount, null, receipt_date, receipt_no, 0 from receipts
    where customer_id = p_customer and status = 'ACTIVE' and receipt_date::date between p_from and p_to and (p_company is null or company_id = p_company)
  )
  select null::timestamptz, 'OPENING', 'OPENING', null::numeric, null::numeric, bal, null::text from opening where is_active_user()
  union all
  select * from (
    select tx_date, doc_no, kind, debit, credit,
           (select bal from opening) + sum(debit - credit) over (order by k_date, k_no, k_sub, tx_date, doc_no),
           against
    from tx where is_active_user()
    order by k_date, k_no, k_sub, tx_date, doc_no
  ) t
$$;
revoke execute on function customer_statement(bigint, date, date, bigint) from public, anon;
grant execute on function customer_statement(bigint, date, date, bigint) to authenticated;

notify pgrst, 'reload schema';
