-- 77: Existing records get the new code style: first letter of the name + creation number (A001, B002 …, in creation order).
--     Not changed (the system uses these codes): uoms (printed on invoices), paymodes, taxes, locations, currencies, India masters.
--     Records are linked by id everywhere, so changing codes does not affect invoices, stock or history.
do $$
declare t text;
begin
  foreach t in array array['customers', 'suppliers', 'products', 'customer_groups', 'brands', 'areas', 'bins', 'banks', 'terms', 'categories'] loop
    -- step 1: temporary codes (avoids clashes while renumbering)
    execute format('update %I set code = ''~'' || id', t);
    -- step 2: letter + creation number
    execute format($q$
      update %I x set code = coalesce(substring(upper(coalesce(x.name, '')) from '[A-Z0-9]'), 'X') || lpad(r.n::text, 3, '0')
        from (select id, row_number() over (order by id) as n from %I) r
       where r.id = x.id$q$, t, t);
  end loop;
end $$;
