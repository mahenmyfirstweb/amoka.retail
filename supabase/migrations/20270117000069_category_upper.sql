-- 69: Category and sub category names always in CAPITAL LETTERS.
create or replace function categories_name_upper()
returns trigger language plpgsql set search_path = public as $$
begin
  new.name := upper(trim(new.name));
  return new;
end $$;

drop trigger if exists categories_name_upper on categories;
create trigger categories_name_upper before insert or update of name on categories
  for each row execute function categories_name_upper();

update categories set name = upper(trim(name)) where name is distinct from upper(trim(name));
