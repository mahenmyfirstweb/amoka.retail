-- 63: customers get a postal code; shop / customer names are always stored in capital letters.
-- (Contact person, phone, address and postal code are required on the entry forms. They are not
-- enforced in the database because group-company invoices create customer rows automatically.)
alter table customers add column if not exists postal_code text;

create or replace function customers_name_upper() returns trigger language plpgsql as $$
begin
  new.name := upper(trim(new.name));
  return new;
end $$;

drop trigger if exists customers_name_upper on customers;
create trigger customers_name_upper before insert or update of name on customers
  for each row execute function customers_name_upper();

update customers set name = upper(trim(name)) where name is distinct from upper(trim(name));
