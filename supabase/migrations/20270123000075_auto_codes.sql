-- 75: Codes are made automatically when left empty (existing codes never change).
--   'seq'  : prefix + running number            customers C000001…, suppliers S0001…
--   'name' : letters from the name               "Personal Care" -> PC, "Wholesale" -> WHO (WHO2 if taken)
--   products: main category code + running no.  BEV-0029, GRO-0135 … (P-0001 without a category)
create or replace function auto_code()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_mode text := tg_argv[0];
  v_prefix text := coalesce(tg_argv[1], '');
  v_width int := coalesce(tg_argv[2], '4')::int;
  v_base text; v_code text; v_n bigint; v_i int := 1; v_taken boolean;
  v_words text[];
begin
  if tg_op = 'UPDATE' and coalesce(trim(new.code), '') = '' then new.code := old.code; return new; end if;
  if coalesce(trim(new.code), '') <> '' then new.code := upper(trim(new.code)); return new; end if;

  if tg_table_name = 'products' then
    select coalesce(m.code, c.code) into v_prefix
      from categories c left join categories m on m.id = c.parent_id where c.id = new.category_id;
    v_prefix := coalesce(split_part(v_prefix, '-', 1), 'P') || '-';
    v_mode := 'seq';
  end if;

  if v_mode = 'seq' then
    execute format('select coalesce(max(substring(code from %L)::bigint), 0) from %I where code ~ %L',
                   '^' || v_prefix || '([0-9]+)$', tg_table_name, '^' || v_prefix || '[0-9]+$') into v_n;
    new.code := v_prefix || lpad((v_n + 1)::text, v_width, '0');
    return new;
  end if;

  -- name mode
  v_words := regexp_split_to_array(trim(regexp_replace(upper(coalesce(new.name, '')), '[^A-Z0-9 ]', ' ', 'g')), '\s+');
  if array_length(v_words, 1) > 1 then
    v_base := '';
    for i in 1 .. least(array_length(v_words, 1), 4) loop v_base := v_base || left(v_words[i], 1); end loop;
  else
    v_base := left(coalesce(v_words[1], ''), 3);
  end if;
  if v_base = '' then v_base := 'X'; end if;
  v_code := v_base;
  loop
    execute format('select exists (select 1 from %I where code = %L)', tg_table_name, v_code) into v_taken;
    exit when not v_taken;
    v_i := v_i + 1;
    v_code := v_base || v_i;
  end loop;
  new.code := v_code;
  return new;
end $$;

do $$
declare t text; a text;
begin
  for t, a in values
    ('customers', '''seq'', ''C'', ''6'''), ('suppliers', '''seq'', ''S'', ''4'''), ('products', '''seq'''),
    ('customer_groups', '''name'''), ('terms', '''name'''), ('banks', '''name'''), ('paymodes', '''name'''),
    ('taxes', '''name'''), ('areas', '''name'''), ('bins', '''name'''), ('brands', '''name'''), ('uoms', '''name'''),
    ('locations', '''name'''), ('categories', '''name''')
  loop
    execute format('drop trigger if exists %I on %I', t || '_auto_code', t);
    execute format('create trigger %I before insert or update of code on %I for each row execute function auto_code(%s)', t || '_auto_code', t, a);
  end loop;
end $$;
