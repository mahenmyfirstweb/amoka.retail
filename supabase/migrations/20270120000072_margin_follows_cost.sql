-- 72: Margin % follows the prices. When the cost changes (e.g. goods received / GRN) the sales price stays
--     and the Margin % is recalculated; typing a Margin % on the product page still sets the sales price there.
create or replace function products_margin_price()
returns trigger language plpgsql set search_path = public as $$
declare
  incl boolean;
  rate numeric;
  sell numeric;
begin
  if tg_op <> 'UPDATE' then return new; end if;
  -- only when the cost or sales price changed and the margin was not typed in the same save
  if new.cost_price is not distinct from old.cost_price and new.sell_price is not distinct from old.sell_price then return new; end if;
  if new.margin_pct is distinct from old.margin_pct then return new; end if;
  if coalesce(new.sell_price, 0) <= 0 or coalesce(new.cost_price, 0) <= 0 then return new; end if;
  select s.tax_inclusive, s.tax_rate into incl, rate from settings s order by s.id limit 1;
  sell := case when coalesce(incl, false) and new.taxable then new.sell_price / (1 + coalesce(new.tax_rate, rate, 0) / 100) else new.sell_price end;
  new.margin_pct := round((sell - new.cost_price) / sell * 100, 2);
  return new;
end $$;
