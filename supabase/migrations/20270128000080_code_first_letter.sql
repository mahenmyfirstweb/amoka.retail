-- 80: Automatic code uses the first LETTER of the name ("7 DAYS" -> D…, not 7…). Day terms renumbered in days order.
create or replace function auto_code()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_letter text; v_n bigint;
begin
  if tg_op = 'UPDATE' and coalesce(trim(new.code), '') = '' then new.code := old.code; return new; end if;
  if coalesce(trim(new.code), '') <> '' then new.code := upper(trim(new.code)); return new; end if;
  v_letter := coalesce(substring(upper(coalesce(new.name, '')) from '[A-Z]'), substring(coalesce(new.name, '') from '[0-9]'), 'X');
  execute format('select coalesce(max(substring(code from %L)::bigint), 0) from %I where code ~ %L',
                 '^[A-Z0-9]([0-9]{3,})$', tg_table_name, '^[A-Z0-9][0-9]{3,}$') into v_n;
  new.code := v_letter || lpad((v_n + 1)::text, 3, '0');
  return new;
end $$;

update terms set code = '~' || id;
update terms t set code = coalesce(substring(upper(t.name) from '[A-Z]'), 'T') || lpad(r.n::text, 3, '0')
  from (select id, row_number() over (order by days, id) as n from terms) r where r.id = t.id;
