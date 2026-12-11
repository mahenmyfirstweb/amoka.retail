-- 84: Store keeper = inventory + product photos, without seeing prices.
--   product_photos : upload / change product photos only (no other product changes)
--   hide_prices    : hide cost, margin, prices and sales money on the admin screens (never applies to ADMIN)
--   STOREKEEPER role: web portal, stock adjust / take / transfer, product photos, prices hidden.

-- main photo: only the photo column, for users with product_photos (or products)
create or replace function set_product_photo(p_product bigint, p_url text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (can('products') or can('product_photos')) then
    raise exception 'You do not have permission to change product photos' using errcode = '42501';
  end if;
  update products set image_url = nullif(trim(p_url), '') where id = p_product;
end $$;
revoke execute on function set_product_photo(bigint, text) from public, anon;
grant execute on function set_product_photo(bigint, text) to authenticated;

-- gallery photos
drop policy if exists insert_perm on product_images;
drop policy if exists delete_perm on product_images;
create policy insert_perm on product_images for insert to authenticated with check (can('products') or can('product_photos'));
create policy delete_perm on product_images for delete to authenticated using (can('products') or can('product_photos'));

-- photo files in storage
drop policy if exists "product images: staff upload" on storage.objects;
create policy "product images: staff upload" on storage.objects
  for insert to authenticated with check (bucket_id = 'product-images' and (public.can('products') or public.can('product_photos')));

-- STOREKEEPER: inventory + photos, no prices (no product price edit, no purchase / supplier costs)
delete from role_permissions where role = 'STOREKEEPER' and area in ('products', 'purchase', 'suppliers', 'sales_delivery', 'prices', 'reports');
insert into role_permissions (role, area)
values ('STOREKEEPER', 'web_portal'), ('STOREKEEPER', 'stock'), ('STOREKEEPER', 'product_photos'), ('STOREKEEPER', 'hide_prices')
on conflict do nothing;
-- Price Change list is prices only
insert into role_menu_hidden (role, path) values ('STOREKEEPER', '/products/price-changes') on conflict do nothing;

notify pgrst, 'reload schema';
