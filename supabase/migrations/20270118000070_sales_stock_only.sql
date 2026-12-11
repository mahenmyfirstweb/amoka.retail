-- 70: Sales app catalog: show all products (with and without stock) or only products with stock at the salesman's location.
alter table settings add column if not exists sales_stock_only boolean not null default false;
