-- 78: Names in CAPITAL LETTERS for all master lists (customers and categories already were).
--     Products: first letter of every word in capitals (the rest kept as typed, e.g. "mango juice 1L" -> "Mango Juice 1L").
create or replace function name_upper()
returns trigger language plpgsql set search_path = public as $$
begin
  new.name := upper(trim(new.name));
  return new;
end $$;

create or replace function name_word_caps()
returns trigger language plpgsql set search_path = public as $$
begin
  new.name := (select string_agg(upper(left(w, 1)) || substr(w, 2), ' ' order by i)
                 from regexp_split_to_table(regexp_replace(trim(new.name), '\s+', ' ', 'g'), ' ') with ordinality as x(w, i));
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['suppliers', 'customer_groups', 'terms', 'banks', 'paymodes', 'taxes', 'areas', 'bins', 'brands',
                           'uoms', 'locations', 'vehicles', 'currencies', 'india_customers', 'india_suppliers', 'india_bank_accounts'] loop
    execute format('drop trigger if exists %I on %I', t || '_name_upper', t);
    execute format('create trigger %I before insert or update of name on %I for each row execute function name_upper()', t || '_name_upper', t);
    execute format('update %I set name = upper(trim(name)) where name is distinct from upper(trim(name))', t);
  end loop;
end $$;

drop trigger if exists products_name_caps on products;
create trigger products_name_caps before insert or update of name on products for each row execute function name_word_caps();
update products set name = name where name is distinct from
  (select string_agg(upper(left(w, 1)) || substr(w, 2), ' ' order by i)
     from regexp_split_to_table(regexp_replace(trim(name), '\s+', ' ', 'g'), ' ') with ordinality as x(w, i));
