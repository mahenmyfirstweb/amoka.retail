-- 82: Salesman rewards (new menu "Salesman Rewards" + "My Rewards" in the sales app).
--   Each month a salesman has a sales target and a collection target.
--   Sales      = invoices made by the salesman minus his sales returns (not VOID), in that month (Singapore time).
--   Collection = payments (receipts) collected by the salesman in that month — for any invoice, this month or earlier.
--   Points     = % of target reached (max 150%), weighted 40% sales + 60% collection (set per year in reward_rules).
--   Month end the admin locks the month (points are frozen, can be adjusted with a note).
--   Year end: total points x point value (decided by the admin) = bonus.

create table if not exists reward_rules (
  year               int primary key,
  sales_weight       numeric(5,2) not null default 40,
  collection_weight  numeric(5,2) not null default 60,
  max_pct            numeric(6,2) not null default 150,
  point_value        numeric(12,4),                  -- SGD per point; empty until decided at year end
  notes              text,
  updated_at         timestamptz not null default now()
);

create table if not exists reward_targets (
  id                 bigint generated always as identity primary key,
  user_id            uuid not null references profiles(id) on delete cascade,
  month              date not null check (extract(day from month) = 1),
  sales_target       numeric(14,2) not null default 0,
  collection_target  numeric(14,2) not null default 0,
  unique (user_id, month)
);

create table if not exists reward_months (
  id                 bigint generated always as identity primary key,
  user_id            uuid not null references profiles(id) on delete cascade,
  month              date not null,
  sales_target       numeric(14,2) not null default 0,
  collection_target  numeric(14,2) not null default 0,
  sales              numeric(14,2) not null default 0,
  collection         numeric(14,2) not null default 0,
  sales_pct          numeric(7,2),
  collection_pct     numeric(7,2),
  points             numeric(10,2) not null default 0,
  adjust             numeric(10,2) not null default 0,  -- + / - by the admin, with a note
  note               text,
  locked_at          timestamptz not null default now(),
  locked_by          uuid references profiles(id) default auth.uid(),
  unique (user_id, month)
);

create table if not exists reward_payouts (
  year         int not null,
  user_id      uuid not null references profiles(id) on delete cascade,
  points       numeric(12,2) not null default 0,
  point_value  numeric(12,4) not null default 0,
  amount       numeric(14,2) not null default 0,
  paid_at      timestamptz,
  paid_by      uuid references profiles(id),
  note         text,
  primary key (year, user_id)
);

alter table reward_rules   enable row level security;
alter table reward_targets enable row level security;
alter table reward_months  enable row level security;
alter table reward_payouts enable row level security;
drop policy if exists "reward_rules read" on reward_rules;
drop policy if exists "reward_rules write" on reward_rules;
drop policy if exists "reward_targets read" on reward_targets;
drop policy if exists "reward_targets write" on reward_targets;
drop policy if exists "reward_months read" on reward_months;
drop policy if exists "reward_months write" on reward_months;
drop policy if exists "reward_payouts read" on reward_payouts;
drop policy if exists "reward_payouts write" on reward_payouts;
create policy "reward_rules read"    on reward_rules   for select to authenticated using (is_active_user());
create policy "reward_rules write"   on reward_rules   for all    to authenticated using (can('rewards')) with check (can('rewards'));
create policy "reward_targets read"  on reward_targets for select to authenticated using (can('rewards') or user_id = auth.uid());
create policy "reward_targets write" on reward_targets for all    to authenticated using (can('rewards')) with check (can('rewards'));
create policy "reward_months read"   on reward_months  for select to authenticated using (can('rewards') or user_id = auth.uid());
create policy "reward_months write"  on reward_months  for all    to authenticated using (can('rewards')) with check (can('rewards'));
create policy "reward_payouts read"  on reward_payouts for select to authenticated using (can('rewards') or user_id = auth.uid());
create policy "reward_payouts write" on reward_payouts for all    to authenticated using (can('rewards')) with check (can('rewards'));

-- Live figures for one month, for every salesman with a target that month.
create or replace function reward_calc(p_month date)
returns table (user_id uuid, sales_target numeric, collection_target numeric, sales numeric, collection numeric,
               sales_pct numeric, collection_pct numeric, points numeric)
language sql stable security definer set search_path = public as $$
  with r as (
    select coalesce(max(sales_weight), 40) sw, coalesce(max(collection_weight), 60) cw, coalesce(max(max_pct), 150) mx
      from reward_rules where year = extract(year from p_month)::int
  ),
  t as (select * from reward_targets where month = date_trunc('month', p_month)::date),
  s as (
    select d.user_id, sum(case when d.type = 'INVOICE' then d.total else -d.total end) amt
      from sales_docs d
     where d.type in ('INVOICE', 'RETURN') and d.status <> 'VOID'
       and (d.doc_date at time zone 'Asia/Singapore')::date >= date_trunc('month', p_month)::date
       and (d.doc_date at time zone 'Asia/Singapore')::date <  (date_trunc('month', p_month) + interval '1 month')::date
     group by 1
  ),
  c as (
    select x.user_id, sum(x.amount) amt
      from receipts x
     where x.status = 'ACTIVE'
       and (x.receipt_date at time zone 'Asia/Singapore')::date >= date_trunc('month', p_month)::date
       and (x.receipt_date at time zone 'Asia/Singapore')::date <  (date_trunc('month', p_month) + interval '1 month')::date
     group by 1
  ),
  p as (
    select t.user_id, t.sales_target st, t.collection_target ct, coalesce(s.amt, 0) sa, coalesce(c.amt, 0) ca,
           case when t.sales_target > 0 then least(greatest(coalesce(s.amt, 0) / t.sales_target * 100, 0), r.mx) end sp,
           case when t.collection_target > 0 then least(greatest(coalesce(c.amt, 0) / t.collection_target * 100, 0), r.mx) end cp,
           r.sw, r.cw
      from t cross join r
      left join s on s.user_id = t.user_id
      left join c on c.user_id = t.user_id
  )
  select user_id, st, ct, sa, ca, round(sp, 2), round(cp, 2),
         round(case when sp is null and cp is null then 0
                    else (coalesce(sp, 0) * case when sp is null then 0 else sw end + coalesce(cp, 0) * case when cp is null then 0 else cw end)
                         / nullif((case when sp is null then 0 else sw end) + (case when cp is null then 0 else cw end), 0) end, 2)
    from p;
$$;

-- Month by month for a year: locked months from reward_months, open months worked out live.
-- Admin (rewards) sees everyone; a salesman only himself.
create or replace function reward_progress(p_year int, p_user uuid default null)
returns table (user_id uuid, name text, month date, sales_target numeric, collection_target numeric, sales numeric, collection numeric,
               sales_pct numeric, collection_pct numeric, points numeric, adjust numeric, total numeric, locked boolean, note text)
language plpgsql stable security definer set search_path = public as $$
declare m date; v_last date;
begin
  if not is_active_user() then raise exception 'Not allowed'; end if;
  if not can('rewards') then p_user := auth.uid(); end if;   -- salesmen see only their own rewards
  v_last := least(make_date(p_year, 12, 1), date_trunc('month', (now() at time zone 'Asia/Singapore'))::date);
  m := make_date(p_year, 1, 1);
  while m <= v_last loop
    return query
      select rm.user_id, pr.full_name, rm.month, rm.sales_target, rm.collection_target, rm.sales, rm.collection,
             rm.sales_pct, rm.collection_pct, rm.points, rm.adjust, rm.points + rm.adjust, true, rm.note
        from reward_months rm join profiles pr on pr.id = rm.user_id
       where rm.month = m and (p_user is null or rm.user_id = p_user);
    return query
      select c.user_id, pr.full_name, m, c.sales_target, c.collection_target, c.sales, c.collection,
             c.sales_pct, c.collection_pct, c.points, 0::numeric, c.points, false, null::text
        from reward_calc(m) c join profiles pr on pr.id = c.user_id
       where (p_user is null or c.user_id = p_user)
         and not exists (select 1 from reward_months rm where rm.user_id = c.user_id and rm.month = m);
    m := (m + interval '1 month')::date;
  end loop;
end $$;

-- Month end: freeze the points of every salesman with a target that month.
create or replace function reward_lock_month(p_month date) returns int
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  perform assert_can('rewards');
  insert into reward_months (user_id, month, sales_target, collection_target, sales, collection, sales_pct, collection_pct, points)
  select c.user_id, date_trunc('month', p_month)::date, c.sales_target, c.collection_target, c.sales, c.collection, c.sales_pct, c.collection_pct, c.points
    from reward_calc(p_month) c
  on conflict (user_id, month) do update
    set sales_target = excluded.sales_target, collection_target = excluded.collection_target, sales = excluded.sales,
        collection = excluded.collection, sales_pct = excluded.sales_pct, collection_pct = excluded.collection_pct,
        points = excluded.points, locked_at = now(), locked_by = auth.uid();
  get diagnostics v_n = row_count;
  return v_n;
end $$;

create or replace function reward_unlock_month(p_month date) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_can('rewards');
  delete from reward_months where month = date_trunc('month', p_month)::date;
end $$;

do $do$
declare f text;
begin
  -- reward_calc shows everyone's figures: only used inside reward_progress / reward_lock_month
  revoke execute on function reward_calc(date) from public, anon, authenticated;
  foreach f in array array['reward_progress(int, uuid)', 'reward_lock_month(date)', 'reward_unlock_month(date)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $do$;

-- Permissions: admin manages rewards; every sales-app group gets "My Rewards" in the app.
insert into role_permissions (role, area) values ('ADMIN', 'rewards') on conflict do nothing;
insert into role_permissions (role, area)
select distinct role, 'm_rewards' from role_permissions where area = 'mobile_app'
on conflict do nothing;

-- This year's rules (40% sales / 60% collection, max 150%, point value decided at year end)
insert into reward_rules (year) values (extract(year from now() at time zone 'Asia/Singapore')::int) on conflict do nothing;

notify pgrst, 'reload schema';
