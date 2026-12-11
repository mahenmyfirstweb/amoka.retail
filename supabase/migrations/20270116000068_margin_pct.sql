-- 68: Margin % per product. When set, the sales price follows the unit cost:
--     sales price (before GST) = cost / (1 - margin% / 100); carton price = pieces per carton x sales price.
--     So when a GRN changes the cost, the product is re-priced automatically.
alter table products add column if not exists margin_pct numeric(6,2);

create or replace function products_margin_price()
returns trigger language plpgsql set search_path = public as $$
declare
  incl boolean;
  rate numeric;
  ex numeric;
begin
  if new.margin_pct is null or new.margin_pct >= 100 or coalesce(new.cost_price, 0) <= 0 then return new; end if;
  if tg_op = 'UPDATE' and new.cost_price is not distinct from old.cost_price
     and new.margin_pct is not distinct from old.margin_pct then return new; end if;
  -- the screen already worked the price out when the user typed it; only re-price when the cost changed elsewhere (GRN)
  if tg_op = 'UPDATE' and new.sell_price is distinct from old.sell_price then return new; end if;
  select s.tax_inclusive, s.tax_rate into incl, rate from settings s order by s.id limit 1;
  ex := new.cost_price / (1 - new.margin_pct / 100);
  new.sell_price := round(case when coalesce(incl, false) and new.taxable then ex * (1 + coalesce(new.tax_rate, rate, 0) / 100) else ex end, 2);
  if coalesce(new.pcs_per_carton, 1) > 1 then new.sell_price_carton := round(new.sell_price * new.pcs_per_carton, 2); end if;
  return new;
end $$;

drop trigger if exists products_margin_price on products;
create trigger products_margin_price before insert or update on products
  for each row execute function products_margin_price();
