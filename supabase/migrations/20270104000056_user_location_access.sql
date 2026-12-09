-- 56: Location access per user.
-- profiles.location_ids = the locations a user may see and work in; NULL (or empty) = all locations.
-- ADMIN always sees all. Enforced with RESTRICTIVE read policies, so existing policies stay as they are.
alter table profiles add column if not exists location_ids bigint[];

create or replace function loc_ok(p_loc bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select p_loc is null or coalesce((
    select p.role = 'ADMIN' or p.location_ids is null or cardinality(p.location_ids) = 0 or p_loc = any (p.location_ids)
      from profiles p where p.id = auth.uid()), true)
$$;
grant execute on function loc_ok(bigint) to authenticated;

do $$
declare t text;
begin
  -- tables with one location
  foreach t in array array['locations:id', 'sales_docs:location_id', 'purchase_docs:location_id', 'receipts:location_id',
                           'stock_adjustments:location_id', 'stock_intakes:location_id', 'stock_movements:location_id',
                           'stocks:location_id', 'cash_sessions:location_id', 'held_carts:location_id', 'bins:location_id'] loop
    execute format('drop policy if exists "loc_access" on %I', split_part(t, ':', 1));
    execute format('create policy "loc_access" on %I as restrictive for select to authenticated using (loc_ok(%I))',
                   split_part(t, ':', 1), split_part(t, ':', 2));
  end loop;
  -- transfers / requests: visible if either side is allowed
  foreach t in array array['stock_transfers', 'stock_requests'] loop
    execute format('drop policy if exists "loc_access" on %I', t);
    execute format('create policy "loc_access" on %I as restrictive for select to authenticated using (loc_ok(from_location_id) or loc_ok(to_location_id))', t);
  end loop;
end $$;
