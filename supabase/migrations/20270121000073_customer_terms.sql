-- 73: Credit terms from the Terms master. A term has credit days AND a credit limit (money).
--     Each customer picks a term; its days and limit are copied to the customer, which the existing
--     invoice check uses (overdue invoices -> blocked; outstanding + new invoice over the limit -> blocked).
--     Changing a term in the master updates every customer on that term.
alter table terms add column if not exists credit_limit numeric(14,2) not null default 0;
alter table customers add column if not exists term_id bigint references terms(id);

-- existing customers: every days + limit combination gets a term (no customer value is lost)
insert into terms (code, name, days, credit_limit)
select distinct
       case when c.terms_days = 0 then 'COD' else c.terms_days || 'D' end || case when c.credit_limit > 0 then '-' || trim(to_char(c.credit_limit, 'FM999999990')) else '' end,
       case when c.terms_days = 0 then 'CASH / BILL TO BILL' else c.terms_days || ' DAYS' end || case when c.credit_limit > 0 then ' · LIMIT $' || trim(to_char(c.credit_limit, 'FM999,999,990')) else '' end,
       c.terms_days, c.credit_limit
  from customers c
 where not exists (select 1 from terms t where t.days = c.terms_days and t.credit_limit = c.credit_limit)
on conflict (code) do nothing;
update customers c set term_id = (select t.id from terms t where t.days = c.terms_days and t.credit_limit = c.credit_limit order by t.is_active desc, t.id limit 1)
 where c.term_id is null;

-- picking a term fills the customer's days and limit
create or replace function customers_apply_term()
returns trigger language plpgsql set search_path = public as $$
begin
  -- new customer without a term (e.g. added by a salesman in the app): cash term
  if tg_op = 'INSERT' and new.term_id is null then
    select t.id into new.term_id from terms t where t.days = coalesce(new.terms_days, 0) and t.credit_limit = coalesce(new.credit_limit, 0) and t.is_active order by t.id limit 1;
  end if;
  if new.term_id is not null and (tg_op = 'INSERT' or new.term_id is distinct from old.term_id) then
    select t.days, t.credit_limit into new.terms_days, new.credit_limit from terms t where t.id = new.term_id;
  end if;
  return new;
end $$;
drop trigger if exists customers_apply_term on customers;
create trigger customers_apply_term before insert or update of term_id on customers
  for each row execute function customers_apply_term();

-- changing a term updates its customers
create or replace function terms_push_to_customers()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.days is distinct from old.days or new.credit_limit is distinct from old.credit_limit then
    update customers set terms_days = new.days, credit_limit = new.credit_limit where term_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists terms_push_to_customers on terms;
create trigger terms_push_to_customers after update on terms
  for each row execute function terms_push_to_customers();
