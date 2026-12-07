-- =====================================================================
-- amoka.retail ERP & POS  |  39 - Customer-wise price: remember the last price per customer
--   Every saved sales order / invoice (salesman app, web, POS with a customer) stores the unit price of each
--   product in the customer's price list (customer_prices). The next order / invoice for that customer
--   starts with that price; it can still be changed on the line, and the new price is remembered again.
--   Free lines (price 0) and void documents are ignored.
-- Run once in Supabase SQL Editor.
-- =====================================================================

create or replace function trg_remember_customer_price() returns trigger
language plpgsql security definer set search_path = public as $$
declare d sales_docs%rowtype;
begin
  if coalesce(new.price, 0) <= 0 or new.product_id is null then return new; end if;
  select * into d from sales_docs where id = new.doc_id;
  if d.customer_id is null or d.status = 'VOID' or d.type not in ('ORDER','INVOICE') then return new; end if;
  insert into customer_prices (customer_id, product_id, price)
  values (d.customer_id, new.product_id, round(new.price, 2))
  on conflict (customer_id, product_id) do update set price = excluded.price;
  return new;
end $$;
drop trigger if exists sales_lines_remember_price on sales_lines;
create trigger sales_lines_remember_price after insert on sales_lines for each row execute function trg_remember_customer_price();
revoke execute on function trg_remember_customer_price() from public, anon, authenticated;

-- start from what has already been sold: the latest invoice / order price per customer and product
insert into customer_prices (customer_id, product_id, price)
select distinct on (d.customer_id, l.product_id) d.customer_id, l.product_id, round(l.price, 2)
  from sales_lines l join sales_docs d on d.id = l.doc_id
 where d.customer_id is not null and d.status <> 'VOID' and d.type in ('ORDER','INVOICE') and l.price > 0 and l.product_id is not null
 order by d.customer_id, l.product_id, d.doc_date desc, d.id desc
on conflict (customer_id, product_id) do nothing;   -- prices already set in Customer Price are kept

notify pgrst, 'reload schema';
