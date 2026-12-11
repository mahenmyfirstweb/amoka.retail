-- 74: Bill to Bill (0 credit days): only ONE unpaid invoice at a time — the customer pays it before the next invoice.
--     Credit days 7 / 14 / 21 / 30 / 60 / 90 / 100: new invoices allowed until an invoice passes its due date
--     (and while within the credit limit, if the term has one). Users with "Override credit limit" can still invoice.
update terms set name = 'BILL TO BILL' where days = 0 and credit_limit = 0;
insert into terms (code, name, days, credit_limit) values
  ('7D', '7 DAYS', 7, 0), ('14D', '14 DAYS', 14, 0), ('21D', '21 DAYS', 21, 0), ('30D', '30 DAYS', 30, 0),
  ('60D', '60 DAYS', 60, 0), ('90D', '90 DAYS', 90, 0), ('100D', '100 DAYS', 100, 0)
on conflict (code) do update set name = excluded.name;

create or replace function customer_credit_status(p_customer bigint, p_new_amount numeric default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c customers%rowtype;
  v_today date := (now() at time zone 'Asia/Singapore')::date;
  v_out numeric;
  v_over numeric; v_cnt int; v_oldest date;
  v_open numeric; v_open_cnt int; v_open_no text;
  v_reason text; v_msg text;
begin
  if not is_active_user() then raise exception 'Not allowed'; end if;
  select * into c from customers where id = p_customer;
  if not found then raise exception 'Customer not found'; end if;

  v_out := coalesce(customer_outstanding(p_customer), 0);
  select coalesce(sum(total - paid - credited), 0), count(*), min(coalesce(due_date, doc_date::date))
    into v_over, v_cnt, v_oldest
    from sales_docs
   where customer_id = p_customer and type = 'INVOICE' and status <> 'VOID'
     and total - paid - credited > 0.004
     and coalesce(due_date, (doc_date at time zone 'Asia/Singapore')::date) < v_today;
  select coalesce(sum(total - paid - credited), 0), count(*), min(doc_no)
    into v_open, v_open_cnt, v_open_no
    from sales_docs
   where customer_id = p_customer and type = 'INVOICE' and status <> 'VOID' and total - paid - credited > 0.004;

  if coalesce(c.terms_days, 0) = 0 and v_open > 0.004 then
    v_reason := 'BILL_TO_BILL';
    v_msg := format('%s is on Bill to Bill: invoice %s ($%s) is not paid yet. Collect the payment before creating a new invoice.',
                    c.name, v_open_no, to_char(v_open, 'FM999,999,990.00'));
  elsif v_over > 0.004 then
    v_reason := 'OVERDUE';
    v_msg := format('%s has %s overdue invoice(s) totalling $%s (oldest due %s). Credit term of %s days is over — collect the payment before creating a new invoice.',
                    c.name, v_cnt, to_char(v_over, 'FM999,999,990.00'), to_char(v_oldest, 'DD/MM/YYYY'), c.terms_days);
  elsif c.credit_limit > 0 and v_out + coalesce(p_new_amount, 0) > c.credit_limit + 0.004 then
    v_reason := 'LIMIT';
    v_msg := format('%s has reached the credit limit. Outstanding $%s + this invoice $%s is more than the limit $%s. Collect the payment for further process.',
                    c.name, to_char(v_out, 'FM999,999,990.00'), to_char(coalesce(p_new_amount, 0), 'FM999,999,990.00'),
                    to_char(c.credit_limit, 'FM999,999,990.00'));
  end if;

  return jsonb_build_object(
    'outstanding', v_out,
    'credit_limit', c.credit_limit,
    'available', case when c.credit_limit > 0 then greatest(c.credit_limit - v_out, 0) end,
    'overdue_amount', v_over,
    'overdue_count', v_cnt,
    'oldest_due', v_oldest,
    'terms_days', c.terms_days,
    'blocked', v_reason is not null,
    'reason', v_reason,
    'message', v_msg);
end $$;
revoke execute on function customer_credit_status(bigint, numeric) from public, anon;
grant execute on function customer_credit_status(bigint, numeric) to authenticated;
