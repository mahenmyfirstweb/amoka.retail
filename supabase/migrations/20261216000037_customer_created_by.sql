-- =====================================================================
-- amoka.retail ERP & POS  |  37 - Who created each customer
--   Customers are shared by all salesmen; record the user who created the customer
--   (shown in the salesman app and in the Customers report). Run once in Supabase SQL Editor.
-- =====================================================================

-- no foreign key on purpose: keeps customer -> profiles (salesman) joins unambiguous
alter table customers add column if not exists created_by uuid default auth.uid();
alter table customers add column if not exists created_by_name text;

create or replace function trg_customer_created_by() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_by := coalesce(new.created_by, auth.uid());
  if new.created_by is not null and new.created_by_name is null then
    select coalesce(nullif(full_name, ''), username) into new.created_by_name from profiles where id = new.created_by;
  end if;
  return new;
end $$;
drop trigger if exists customers_created_by on customers;
create trigger customers_created_by before insert on customers for each row execute function trg_customer_created_by();
revoke execute on function trg_customer_created_by() from public, anon, authenticated;

-- existing customers: the salesman app saved the creating salesman as the customer's salesman
update customers c
   set created_by = c.salesman_id,
       created_by_name = (select coalesce(nullif(p.full_name, ''), p.username) from profiles p where p.id = c.salesman_id)
 where c.created_by is null and c.salesman_id is not null;

notify pgrst, 'reload schema';
