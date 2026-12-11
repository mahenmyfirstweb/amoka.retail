-- 79: Day terms and credit limit are separate. A term is days only (Bill to Bill, 7, 14 … days);
--     the credit limit ($) is typed on each customer. Customers keep their current days and limit.
create or replace function customers_apply_term()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' and new.term_id is null then
    select t.id into new.term_id from terms t where t.days = coalesce(new.terms_days, 0) and t.is_active order by t.credit_limit, t.id limit 1;
  end if;
  if new.term_id is not null and (tg_op = 'INSERT' or new.term_id is distinct from old.term_id) then
    select t.days into new.terms_days from terms t where t.id = new.term_id;
  end if;
  return new;
end $$;

create or replace function terms_push_to_customers()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.days is distinct from old.days then
    update customers set terms_days = new.days where term_id = new.id;
  end if;
  return new;
end $$;

-- customers on a "days + limit" term move to the plain days term (their limit stays on the customer)
update customers c set term_id = (select t.id from terms t where t.days = c.terms_days and t.credit_limit = 0 order by t.is_active desc, t.id limit 1)
 where c.term_id in (select id from terms where credit_limit > 0)
   and exists (select 1 from terms t where t.days = c.terms_days and t.credit_limit = 0);
delete from terms t where t.credit_limit > 0 and not exists (select 1 from customers c where c.term_id = t.id);
update terms set credit_limit = 0 where credit_limit <> 0;
