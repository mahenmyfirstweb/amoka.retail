-- 66: product details like the old system's Add/Edit Product screen.
alter table products
  add column if not exists parent_code       text,
  add column if not exists supplier_id       bigint references suppliers(id) on delete set null,
  add column if not exists carton_uom_id     bigint references uoms(id) on delete set null,
  add column if not exists weight            text,
  add column if not exists tax_rate          numeric(6,2),          -- item-wise tax %; empty = company GST rate
  add column if not exists incentive         numeric(14,2) not null default 0,
  add column if not exists department        text,
  add column if not exists country_of_origin text,
  add column if not exists specification     text,
  add column if not exists product_group     text,
  add column if not exists display_order     integer,
  add column if not exists show_product      boolean not null default true,   -- shown in the sales app catalog
  add column if not exists carton_cost       numeric(14,2) not null default 0,
  add column if not exists sell_price_carton numeric(14,2) not null default 0,
  add column if not exists min_price         numeric(14,2) not null default 0,
  add column if not exists min_price_carton  numeric(14,2) not null default 0,
  add column if not exists outlet_price      numeric(14,2) not null default 0,
  add column if not exists min_outlet_price  numeric(14,2) not null default 0;

-- Bin (shelf) of a product in each warehouse.
create table if not exists product_bins (
  product_id  bigint not null references products(id) on delete cascade,
  location_id bigint not null references locations(id) on delete cascade,
  bin_id      bigint references bins(id) on delete set null,
  primary key (product_id, location_id)
);
alter table product_bins enable row level security;
drop policy if exists "product_bins read" on product_bins;
create policy "product_bins read" on product_bins for select to authenticated using (is_active_user());
drop policy if exists "product_bins write" on product_bins;
create policy "product_bins write" on product_bins for all to authenticated using (can('products')) with check (can('products'));
grant select, insert, update, delete on product_bins to authenticated;
revoke all on product_bins from anon;

-- Average cost of a product: weighted average of goods received (GRN), falls back to the cost price.
create or replace function product_avg_cost(p_product bigint) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select round(sum(l.line_total) / nullif(sum(l.qty), 0), 4)
       from purchase_lines l join purchase_docs d on d.id = l.doc_id
      where l.product_id = p_product and d.type = 'GRN' and d.status <> 'VOID' and l.qty > 0),
    (select cost_price from products where id = p_product))
  where is_active_user()
$$;
revoke execute on function product_avg_cost(bigint) from public, anon;
grant execute on function product_avg_cost(bigint) to authenticated;

notify pgrst, 'reload schema';
