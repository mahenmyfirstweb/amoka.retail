-- 71: Display order of categories and sub categories (sales app, POS, dropdowns). Lower number shows first.
alter table categories add column if not exists sort_order int;
update categories c set sort_order = x.n * 10
  from (select id, row_number() over (partition by parent_id order by name) as n from categories) x
 where x.id = c.id and c.sort_order is null;
