-- 76: Automatic code = first letter of the name + creation number of that list (3 digits), e.g. A001, B002, A003.
--     Used when the code is left empty; existing codes never change.
create or replace function auto_code()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_letter text; v_n bigint;
begin
  if tg_op = 'UPDATE' and coalesce(trim(new.code), '') = '' then new.code := old.code; return new; end if;
  if coalesce(trim(new.code), '') <> '' then new.code := upper(trim(new.code)); return new; end if;
  v_letter := coalesce(substring(upper(coalesce(new.name, '')) from '[A-Z0-9]'), 'X');
  execute format('select coalesce(max(substring(code from %L)::bigint), 0) from %I where code ~ %L',
                 '^[A-Z0-9]([0-9]{3,})$', tg_table_name, '^[A-Z0-9][0-9]{3,}$') into v_n;
  new.code := v_letter || lpad((v_n + 1)::text, 3, '0');
  return new;
end $$;
