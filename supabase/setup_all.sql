-- =====================================================================
-- amoka.retail ERP & POS - COMPLETE SUPABASE SETUP (generated from supabase/migrations)
-- Paste this whole file into Supabase SQL Editor and click Run.
-- =====================================================================

-- =====================================================================
-- amoka.retail ERP & POS  |  01 - TABLES
-- Run in Supabase: SQL Editor -> New query -> paste -> Run.
-- Order: 01_tables -> 02_functions -> 03_security -> 04_seed
-- =====================================================================

-- ---------- Company & security ----------

create table if not exists settings (
  id              int primary key default 1 check (id = 1),
  company_name    text not null,
  address         text,
  phone           text,
  email           text,
  website         text,
  tax_reg_no      text,
  currency        text not null default 'SGD',
  tax_name        text not null default 'GST',
  tax_rate        numeric(5,2) not null default 9,
  tax_inclusive   boolean not null default false,
  receipt_footer  text,
  invoice_terms   text,
  logo_url        text,
  updated_at      timestamptz not null default now()
);

create table if not exists locations (
  id          bigint generated always as identity primary key,
  code        text not null unique,
  name        text not null,
  address     text,
  phone       text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

-- Roles: ADMIN | ACCOUNTS | MANAGER | CASHIER | SALESMAN | STOREKEEPER
create table if not exists profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  username     text unique,
  full_name    text not null default '',
  phone        text,
  role         text not null default 'SALESMAN'
               check (role in ('ADMIN','ACCOUNTS','MANAGER','CASHIER','SALESMAN','STOREKEEPER')),
  location_id  bigint references locations(id),
  is_active    boolean not null default false,   -- an admin must activate new users
  created_at   timestamptz not null default now()
);

-- Editable permission matrix (like "User Roles"): which role may write in which area.
create table if not exists role_permissions (
  area  text not null,
  role  text not null,
  primary key (area, role)
);

create table if not exists doc_sequences (
  key      text primary key,
  prefix   text not null,
  next_no  bigint not null default 1
);

-- ---------- General masters ----------

create table if not exists currencies (
  code       text primary key,
  name       text not null,
  rate       numeric(14,6) not null default 1,
  is_active  boolean not null default true
);

create table if not exists taxes (
  id         bigint generated always as identity primary key,
  code       text not null unique,
  name       text not null,
  rate       numeric(5,2) not null default 0,
  is_active  boolean not null default true
);

create table if not exists terms (
  id         bigint generated always as identity primary key,
  code       text not null unique,
  name       text not null,
  days       int not null default 0,
  is_active  boolean not null default true
);

create table if not exists areas (
  id         bigint generated always as identity primary key,
  code       text not null unique,
  name       text not null,
  is_active  boolean not null default true
);

create table if not exists banks (
  id          bigint generated always as identity primary key,
  code        text not null unique,
  name        text not null,
  account_no  text,
  branch      text,
  is_active   boolean not null default true
);

create table if not exists paymodes (
  id          bigint generated always as identity primary key,
  code        text not null unique,
  name        text not null,
  is_cash     boolean not null default false,
  sort_order  int not null default 0,
  is_active   boolean not null default true
);

create table if not exists customer_groups (
  id            bigint generated always as identity primary key,
  code          text not null unique,
  name          text not null,
  discount_pct  numeric(5,2) not null default 0,
  is_active     boolean not null default true
);

-- ---------- Products ----------

create table if not exists categories (
  id         bigint generated always as identity primary key,
  code       text not null unique,
  name       text not null,
  parent_id  bigint references categories(id),   -- set = sub category
  is_active  boolean not null default true
);

create table if not exists brands (
  id         bigint generated always as identity primary key,
  code       text not null unique,
  name       text not null,
  is_active  boolean not null default true
);

create table if not exists uoms (
  id         bigint generated always as identity primary key,
  code       text not null unique,
  name       text not null,
  is_active  boolean not null default true
);

create table if not exists products (
  id               bigint generated always as identity primary key,
  code             text not null unique,
  barcode          text unique,
  name             text not null,
  description      text,
  category_id      bigint references categories(id),
  brand_id         bigint references brands(id),
  uom_id           bigint references uoms(id),
  pcs_per_carton   numeric(14,3) not null default 1,
  cost_price       numeric(14,2) not null default 0,
  sell_price       numeric(14,2) not null default 0,
  wholesale_price  numeric(14,2) not null default 0,
  min_stock        numeric(14,3) not null default 0,
  taxable          boolean not null default true,
  track_stock      boolean not null default true,
  image_url        text,
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists products_name_idx on products (name);

create table if not exists product_images (
  id          bigint generated always as identity primary key,
  product_id  bigint not null references products(id) on delete cascade,
  url         text not null,
  sort_order  int not null default 0
);

create table if not exists price_changes (
  id              bigint generated always as identity primary key,
  product_id      bigint not null references products(id),
  old_sell_price  numeric(14,2) not null,
  new_sell_price  numeric(14,2) not null,
  old_cost_price  numeric(14,2) not null,
  new_cost_price  numeric(14,2) not null,
  user_id         uuid,
  created_at      timestamptz not null default now()
);

create table if not exists bins (
  id           bigint generated always as identity primary key,
  location_id  bigint not null references locations(id),
  code         text not null,
  name         text,
  is_active    boolean not null default true,
  unique (location_id, code)
);

-- ---------- Customers & suppliers ----------

create table if not exists customers (
  id                bigint generated always as identity primary key,
  code              text not null unique,
  name              text not null,
  contact_person    text,
  phone             text,
  email             text,
  address           text,
  delivery_address  text,
  tax_reg_no        text,
  group_id          bigint references customer_groups(id),
  area_id           bigint references areas(id),
  salesman_id       uuid references profiles(id),
  currency_code     text references currencies(code),
  terms_days        int not null default 0,
  credit_limit      numeric(14,2) not null default 0,
  latitude          numeric(10,7),
  longitude         numeric(10,7),
  is_active         boolean not null default true,
  created_at        timestamptz not null default now()
);
create index if not exists customers_name_idx on customers (name);

create table if not exists suppliers (
  id              bigint generated always as identity primary key,
  code            text not null unique,
  name            text not null,
  contact_person  text,
  phone           text,
  email           text,
  address         text,
  tax_reg_no      text,
  currency_code   text references currencies(code),
  terms_days      int not null default 0,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);

create table if not exists customer_prices (
  id           bigint generated always as identity primary key,
  customer_id  bigint not null references customers(id) on delete cascade,
  product_id   bigint not null references products(id) on delete cascade,
  price        numeric(14,2) not null,
  unique (customer_id, product_id)
);

create table if not exists supplier_prices (
  id           bigint generated always as identity primary key,
  supplier_id  bigint not null references suppliers(id) on delete cascade,
  product_id   bigint not null references products(id) on delete cascade,
  price        numeric(14,2) not null,
  unique (supplier_id, product_id)
);

-- ---------- Stock ----------

create table if not exists stocks (
  product_id   bigint not null references products(id),
  location_id  bigint not null references locations(id),
  qty          numeric(14,3) not null default 0,
  primary key (product_id, location_id)
);

-- type: SALE | SALE_RETURN | GRN | PURCHASE_RETURN | TRANSFER_IN | TRANSFER_OUT | ADJUST | STOCKTAKE | VOID
create table if not exists stock_movements (
  id           bigint generated always as identity primary key,
  product_id   bigint not null references products(id),
  location_id  bigint not null references locations(id),
  qty          numeric(14,3) not null,
  balance      numeric(14,3) not null,
  type         text not null,
  ref_no       text,
  note         text,
  user_id      uuid,
  created_at   timestamptz not null default now()
);
create index if not exists stock_movements_product_idx on stock_movements (product_id, location_id);

-- status: OPEN | APPROVED | TRANSFERRED | REJECTED
create table if not exists stock_requests (
  id                bigint generated always as identity primary key,
  doc_no            text not null unique,
  doc_date          timestamptz not null default now(),
  from_location_id  bigint not null references locations(id),  -- location that will send stock
  to_location_id    bigint not null references locations(id),  -- location that needs stock
  status            text not null default 'OPEN',
  notes             text,
  user_id           uuid,
  transfer_id       bigint,
  created_at        timestamptz not null default now()
);

create table if not exists stock_request_lines (
  id          bigint generated always as identity primary key,
  request_id  bigint not null references stock_requests(id) on delete cascade,
  product_id  bigint not null references products(id),
  qty         numeric(14,3) not null check (qty > 0)
);

create table if not exists stock_transfers (
  id                bigint generated always as identity primary key,
  doc_no            text not null unique,
  doc_date          timestamptz not null default now(),
  from_location_id  bigint not null references locations(id),
  to_location_id    bigint not null references locations(id),
  status            text not null default 'COMPLETED',
  request_id        bigint references stock_requests(id),
  notes             text,
  user_id           uuid,
  created_at        timestamptz not null default now()
);

create table if not exists stock_transfer_lines (
  id           bigint generated always as identity primary key,
  transfer_id  bigint not null references stock_transfers(id) on delete cascade,
  product_id   bigint not null references products(id),
  qty          numeric(14,3) not null check (qty > 0)
);

-- type: ADJUST (enter +/- qty) | STOCKTAKE (enter counted qty)
create table if not exists stock_adjustments (
  id           bigint generated always as identity primary key,
  doc_no       text not null unique,
  type         text not null check (type in ('ADJUST','STOCKTAKE')),
  doc_date     timestamptz not null default now(),
  location_id  bigint not null references locations(id),
  reason       text,
  notes        text,
  status       text not null default 'COMPLETED',
  user_id      uuid,
  created_at   timestamptz not null default now()
);

create table if not exists stock_adjustment_lines (
  id             bigint generated always as identity primary key,
  adjustment_id  bigint not null references stock_adjustments(id) on delete cascade,
  product_id     bigint not null references products(id),
  system_qty     numeric(14,3) not null,
  counted_qty    numeric(14,3),
  qty            numeric(14,3) not null
);

-- ---------- Sales ----------

-- type: QUOTE | ORDER | INVOICE | DELIVERY | RETURN
-- status: OPEN | CONVERTED | VOID   (invoice payment state = total - paid - credited)
create table if not exists sales_docs (
  id             bigint generated always as identity primary key,
  doc_no         text not null unique,
  type           text not null check (type in ('QUOTE','ORDER','INVOICE','DELIVERY','RETURN')),
  status         text not null default 'OPEN',
  doc_date       timestamptz not null default now(),
  due_date       date,
  customer_id    bigint references customers(id),
  location_id    bigint not null references locations(id),
  user_id        uuid not null references profiles(id),
  source_id      bigint references sales_docs(id),
  ref_no         text,
  notes          text,
  subtotal       numeric(14,2) not null default 0,
  discount       numeric(14,2) not null default 0,
  tax            numeric(14,2) not null default 0,
  total          numeric(14,2) not null default 0,
  paid           numeric(14,2) not null default 0,
  credited       numeric(14,2) not null default 0,
  is_pos         boolean not null default false,
  signature_url  text,
  void_reason    text,
  client_ref     text unique,   -- idempotency key from the mobile app (offline sync)
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists sales_docs_type_date_idx on sales_docs (type, doc_date desc);
create index if not exists sales_docs_customer_idx on sales_docs (customer_id);
create index if not exists sales_docs_user_idx on sales_docs (user_id);

create table if not exists sales_lines (
  id           bigint generated always as identity primary key,
  doc_id       bigint not null references sales_docs(id) on delete cascade,
  line_no      int not null default 0,
  product_id   bigint not null references products(id),
  description  text not null,
  qty          numeric(14,3) not null,
  price        numeric(14,2) not null,
  discount     numeric(14,2) not null default 0,
  tax_rate     numeric(5,2) not null default 0,
  line_total   numeric(14,2) not null,
  cost         numeric(14,2) not null default 0
);
create index if not exists sales_lines_doc_idx on sales_lines (doc_id);

-- ---------- POS ----------

create table if not exists cash_sessions (
  id             bigint generated always as identity primary key,
  location_id    bigint not null references locations(id),
  user_id        uuid not null references profiles(id),
  status         text not null default 'OPEN',
  opened_at      timestamptz not null default now(),
  closed_at      timestamptz,
  opening_float  numeric(14,2) not null default 0,
  expected_cash  numeric(14,2),
  counted_cash   numeric(14,2),
  notes          text
);

create table if not exists cash_movements (
  id          bigint generated always as identity primary key,
  session_id  bigint not null references cash_sessions(id),
  type        text not null check (type in ('IN','OUT')),
  amount      numeric(14,2) not null check (amount > 0),
  reason      text not null,
  user_id     uuid,
  created_at  timestamptz not null default now()
);

create table if not exists held_carts (
  id           bigint generated always as identity primary key,
  location_id  bigint not null references locations(id),
  user_id      uuid not null references profiles(id),
  label        text not null,
  customer_id  bigint references customers(id),
  data         jsonb not null default '{}',
  created_at   timestamptz not null default now()
);

-- ---------- Receipts (customer payments) ----------

create table if not exists receipts (
  id           bigint generated always as identity primary key,
  receipt_no   text not null unique,
  receipt_date timestamptz not null default now(),
  customer_id  bigint references customers(id),
  location_id  bigint not null references locations(id),
  user_id      uuid not null references profiles(id),
  paymode_id   bigint not null references paymodes(id),
  bank_id      bigint references banks(id),
  amount       numeric(14,2) not null check (amount > 0),
  reference    text,
  cheque_no    text,
  cheque_date  date,
  notes        text,
  status       text not null default 'ACTIVE',
  session_id   bigint references cash_sessions(id),
  created_at   timestamptz not null default now()
);

create table if not exists receipt_allocations (
  id          bigint generated always as identity primary key,
  receipt_id  bigint not null references receipts(id) on delete cascade,
  doc_id      bigint not null references sales_docs(id),
  amount      numeric(14,2) not null check (amount > 0)
);

-- ---------- Purchase ----------

-- type: QUOTE | ORDER | GRN | RETURN
create table if not exists purchase_docs (
  id           bigint generated always as identity primary key,
  doc_no       text not null unique,
  type         text not null check (type in ('QUOTE','ORDER','GRN','RETURN')),
  status       text not null default 'OPEN',
  doc_date     timestamptz not null default now(),
  due_date     date,
  supplier_id  bigint not null references suppliers(id),
  location_id  bigint not null references locations(id),
  user_id      uuid not null references profiles(id),
  source_id    bigint references purchase_docs(id),
  ref_no       text,       -- supplier invoice / DO number
  notes        text,
  subtotal     numeric(14,2) not null default 0,
  discount     numeric(14,2) not null default 0,
  tax          numeric(14,2) not null default 0,
  total        numeric(14,2) not null default 0,
  paid         numeric(14,2) not null default 0,
  credited     numeric(14,2) not null default 0,
  void_reason  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists purchase_docs_type_date_idx on purchase_docs (type, doc_date desc);

create table if not exists purchase_lines (
  id           bigint generated always as identity primary key,
  doc_id       bigint not null references purchase_docs(id) on delete cascade,
  line_no      int not null default 0,
  product_id   bigint not null references products(id),
  description  text not null,
  qty          numeric(14,3) not null,
  price        numeric(14,2) not null,
  discount     numeric(14,2) not null default 0,
  tax_rate     numeric(5,2) not null default 0,
  line_total   numeric(14,2) not null,
  cost         numeric(14,2) not null default 0
);
create index if not exists purchase_lines_doc_idx on purchase_lines (doc_id);

create table if not exists supplier_payments (
  id            bigint generated always as identity primary key,
  payment_no    text not null unique,
  payment_date  timestamptz not null default now(),
  supplier_id   bigint not null references suppliers(id),
  paymode_id    bigint not null references paymodes(id),
  bank_id       bigint references banks(id),
  amount        numeric(14,2) not null check (amount > 0),
  reference     text,
  cheque_no     text,
  cheque_date   date,
  notes         text,
  status        text not null default 'ACTIVE',
  user_id       uuid not null references profiles(id),
  created_at    timestamptz not null default now()
);

create table if not exists payment_allocations (
  id          bigint generated always as identity primary key,
  payment_id  bigint not null references supplier_payments(id) on delete cascade,
  doc_id      bigint not null references purchase_docs(id),
  amount      numeric(14,2) not null check (amount > 0)
);

-- ---------- Accounting ----------

-- type: ASSET | LIABILITY | EQUITY | INCOME | EXPENSE
create table if not exists accounts (
  id         bigint generated always as identity primary key,
  code       text not null unique,
  name       text not null,
  type       text not null check (type in ('ASSET','LIABILITY','EQUITY','INCOME','EXPENSE')),
  parent_id  bigint references accounts(id),
  is_active  boolean not null default true
);

-- type: PAYMENT | RECEIPT | EXPENSE
create table if not exists vouchers (
  id            bigint generated always as identity primary key,
  voucher_no    text not null unique,
  type          text not null check (type in ('PAYMENT','RECEIPT','EXPENSE')),
  voucher_date  timestamptz not null default now(),
  paymode_id    bigint references paymodes(id),
  bank_id       bigint references banks(id),
  party_name    text,
  reference     text,
  cheque_no     text,
  notes         text,
  amount        numeric(14,2) not null default 0,
  status        text not null default 'ACTIVE',
  user_id       uuid references profiles(id),
  created_at    timestamptz not null default now()
);

create table if not exists voucher_lines (
  id           bigint generated always as identity primary key,
  voucher_id   bigint not null references vouchers(id) on delete cascade,
  account_id   bigint not null references accounts(id),
  description  text,
  amount       numeric(14,2) not null check (amount > 0)
);

-- ---------- Opening balances (customer / supplier) ----------

create table if not exists opening_balances (
  id           bigint generated always as identity primary key,
  party_type   text not null check (party_type in ('CUSTOMER','SUPPLIER')),
  party_id     bigint not null,
  amount       numeric(14,2) not null,
  as_of        date not null default current_date,
  doc_id       bigint,   -- invoice / GRN created to carry the balance
  user_id      uuid,
  created_at   timestamptz not null default now()
);


-- =====================================================================
-- amoka.retail ERP & POS  |  02 - BUSINESS FUNCTIONS
-- All stock / money changes happen inside these functions (one DB transaction each).
-- The apps call them with supabase.rpc('function_name', { p: {...} }).
-- =====================================================================

-- ---------- Helpers ----------

create or replace function app_role() returns text
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and is_active
$$;

create or replace function app_location() returns bigint
language sql stable security definer set search_path = public as $$
  select location_id from profiles where id = auth.uid() and is_active
$$;

create or replace function is_active_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and is_active)
$$;

/** true when the current user's role may write in the given area. */
create or replace function can(p_area text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from role_permissions rp
    where rp.area = p_area and rp.role = app_role()
  )
$$;

create or replace function assert_can(p_area text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not can(p_area) then
    raise exception 'You do not have permission for this action (%)', p_area using errcode = '42501';
  end if;
end $$;

create or replace function my_permissions() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(area order by area), '{}') from role_permissions where role = app_role()
$$;

create or replace function next_doc_no(p_key text) returns text
language plpgsql security definer set search_path = public as $$
declare v_prefix text; v_no bigint;
begin
  update doc_sequences set next_no = next_no + 1 where key = p_key
    returning prefix, next_no - 1 into v_prefix, v_no;
  if v_prefix is null then
    insert into doc_sequences (key, prefix, next_no) values (p_key, p_key, 2)
      on conflict (key) do update set next_no = doc_sequences.next_no + 1
      returning prefix, next_no - 1 into v_prefix, v_no;
  end if;
  return v_prefix || '-' || lpad(v_no::text, 6, '0');
end $$;

/** Changes stock for a product at a location and writes a movement row. */
create or replace function move_stock(
  p_product bigint, p_location bigint, p_qty numeric, p_type text,
  p_ref text default null, p_note text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare v_balance numeric;
begin
  if p_qty = 0 then return; end if;
  if not exists (select 1 from products where id = p_product and track_stock) then return; end if;
  insert into stocks (product_id, location_id, qty) values (p_product, p_location, p_qty)
    on conflict (product_id, location_id) do update set qty = stocks.qty + excluded.qty
    returning qty into v_balance;
  insert into stock_movements (product_id, location_id, qty, balance, type, ref_no, note, user_id)
    values (p_product, p_location, p_qty, v_balance, p_type, p_ref, p_note, auth.uid());
end $$;

create or replace function stock_qty(p_product bigint, p_location bigint) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select qty from stocks where product_id = p_product and location_id = p_location), 0)
$$;

/**
 * Prices lines and computes document totals.
 * p_lines: [{product_id, description?, qty, price, discount?}]
 * Returns {lines:[...enriched], subtotal, discount, tax, total}
 * Doc discount is spread proportionally before tax.
 */
create or replace function calc_doc(p_lines jsonb, p_discount numeric, p_tax_inclusive boolean)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_rate numeric := (select tax_rate from settings where id = 1);
  v_lines jsonb := '[]'::jsonb;
  v_gross numeric := 0; v_disc numeric; v_ratio numeric; v_tax numeric := 0; v_net numeric;
  l jsonb; p products%rowtype; v_lt numeric; v_lr numeric; i int := 0;
begin
  if p_lines is null or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one product';
  end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    select * into p from products where id = (l->>'product_id')::bigint;
    if not found then raise exception 'Product % not found', l->>'product_id'; end if;
    if coalesce((l->>'qty')::numeric, 0) <= 0 then raise exception 'Qty must be more than 0 for %', p.name; end if;
    if coalesce((l->>'price')::numeric, 0) < 0 then raise exception 'Price cannot be negative for %', p.name; end if;
    i := i + 1;
    v_lt := round((l->>'qty')::numeric * (l->>'price')::numeric - coalesce((l->>'discount')::numeric, 0), 2);
    v_lr := case when p.taxable then v_rate else 0 end;
    v_gross := v_gross + v_lt;
    v_lines := v_lines || jsonb_build_object(
      'line_no', i,
      'product_id', p.id,
      'description', coalesce(nullif(l->>'description', ''), p.name),
      'qty', (l->>'qty')::numeric,
      'price', (l->>'price')::numeric,
      'discount', round(coalesce((l->>'discount')::numeric, 0), 2),
      'tax_rate', v_lr,
      'line_total', v_lt,
      'cost', p.cost_price);
  end loop;

  v_disc := round(least(greatest(coalesce(p_discount, 0), 0), greatest(v_gross, 0)), 2);
  v_ratio := case when v_gross = 0 then 1 else (v_gross - v_disc) / v_gross end;
  select coalesce(sum(case when p_tax_inclusive
           then (x->>'line_total')::numeric * v_ratio * (x->>'tax_rate')::numeric / (100 + (x->>'tax_rate')::numeric)
           else (x->>'line_total')::numeric * v_ratio * (x->>'tax_rate')::numeric / 100 end), 0)
    into v_tax from jsonb_array_elements(v_lines) x;
  v_tax := round(v_tax, 2);
  v_net := round(v_gross - v_disc, 2);
  return jsonb_build_object(
    'lines', v_lines,
    'discount', v_disc,
    'tax', v_tax,
    'subtotal', case when p_tax_inclusive then v_net - v_tax else v_net end,
    'total', case when p_tax_inclusive then v_net else v_net + v_tax end);
end $$;

/** Selling price for a customer: customer special price, else group discount, else sell price. */
create or replace function get_price(p_product bigint, p_customer bigint default null) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select cp.price from customer_prices cp where cp.customer_id = p_customer and cp.product_id = p_product),
    (select round(p.sell_price * (1 - coalesce(g.discount_pct, 0) / 100), 2)
       from products p
       left join customers c on c.id = p_customer
       left join customer_groups g on g.id = c.group_id
      where p.id = p_product))
$$;

-- =====================================================================
-- SALES
-- =====================================================================

create or replace function sales_area(p_type text) returns text
language sql immutable as $$
  select case p_type
    when 'QUOTE' then 'sales_quote' when 'ORDER' then 'sales_order'
    when 'INVOICE' then 'sales_invoice' when 'DELIVERY' then 'sales_delivery'
    when 'RETURN' then 'sales_return' end
$$;

create or replace function sales_can_convert(p_from text, p_to text) returns boolean
language sql immutable as $$
  select (p_from, p_to) in (('QUOTE','ORDER'),('QUOTE','INVOICE'),('ORDER','INVOICE'),('ORDER','DELIVERY'),
                            ('INVOICE','DELIVERY'),('INVOICE','RETURN'))
$$;

/**
 * Creates a sales document.
 * p: {type, customer_id, location_id?, doc_date?, due_date?, ref_no?, notes?, discount?, source_id?,
 *     client_ref?, signature_url?, lines:[...], payments?:[{paymode_id, amount, reference?}]}
 * internal: p_pos=true + p_session for POS checkout.
 */
create or replace function create_sales_doc(p jsonb, p_pos boolean default false, p_session bigint default null)
returns sales_docs
language plpgsql security definer set search_path = public as $$
declare
  v_type text := p->>'type';
  v_loc bigint := coalesce((p->>'location_id')::bigint, app_location());
  v_cust bigint := (p->>'customer_id')::bigint;
  v_src sales_docs%rowtype;
  v_customer customers%rowtype;
  v_set settings%rowtype;
  v_calc jsonb; v_doc sales_docs%rowtype; v_no text;
  v_date timestamptz := coalesce((p->>'doc_date')::timestamptz, now());
  v_due date := (p->>'due_date')::date;
  v_sign int; v_mtype text; l jsonb; pay jsonb;
  v_remaining numeric; v_applied numeric; v_credit numeric;
begin
  if v_type not in ('QUOTE','ORDER','INVOICE','DELIVERY','RETURN') then raise exception 'Invalid document type'; end if;
  perform assert_can(case when p_pos then 'pos' else sales_area(v_type) end);
  if v_loc is null then raise exception 'Select a location'; end if;
  if v_cust is null and not p_pos then raise exception 'Select a customer'; end if;

  -- Mobile offline sync: same client_ref = same document, never duplicated.
  if p->>'client_ref' is not null then
    select * into v_doc from sales_docs where client_ref = p->>'client_ref';
    if found then return v_doc; end if;
  end if;

  if v_cust is not null then
    select * into v_customer from customers where id = v_cust;
    if not found then raise exception 'Customer not found'; end if;
  end if;

  if p->>'source_id' is not null then
    select * into v_src from sales_docs where id = (p->>'source_id')::bigint for update;
    if not found then raise exception 'Source document not found'; end if;
    if v_src.status <> 'OPEN' then raise exception '% is % and cannot be converted', v_src.doc_no, lower(v_src.status); end if;
    if not sales_can_convert(v_src.type, v_type) then raise exception 'Cannot create % from %', v_type, v_src.type; end if;
    if v_src.customer_id is distinct from v_cust then raise exception 'Customer must match the source document'; end if;
  end if;

  select * into v_set from settings where id = 1;
  v_calc := calc_doc(p->'lines', (p->>'discount')::numeric, v_set.tax_inclusive);

  if v_due is null and v_type = 'INVOICE' and coalesce(v_customer.terms_days, 0) > 0 then
    v_due := (v_date + make_interval(days => v_customer.terms_days))::date;
  end if;

  v_no := next_doc_no(v_type);
  insert into sales_docs (doc_no, type, doc_date, due_date, customer_id, location_id, user_id, source_id,
                          ref_no, notes, subtotal, discount, tax, total, is_pos, client_ref, signature_url)
  values (v_no, v_type, v_date, v_due, v_cust, v_loc, auth.uid(), v_src.id,
          p->>'ref_no', p->>'notes', (v_calc->>'subtotal')::numeric, (v_calc->>'discount')::numeric,
          (v_calc->>'tax')::numeric, (v_calc->>'total')::numeric, p_pos, p->>'client_ref', p->>'signature_url')
  returning * into v_doc;

  insert into sales_lines (doc_id, line_no, product_id, description, qty, price, discount, tax_rate, line_total, cost)
  select v_doc.id, x.line_no, x.product_id, x.description, x.qty, x.price, x.discount, x.tax_rate, x.line_total, x.cost
  from jsonb_to_recordset(v_calc->'lines') as x(line_no int, product_id bigint, description text, qty numeric,
       price numeric, discount numeric, tax_rate numeric, line_total numeric, cost numeric);

  -- Stock: invoices take stock out, returns put it back.
  v_sign := case v_type when 'INVOICE' then -1 when 'RETURN' then 1 else 0 end;
  v_mtype := case v_type when 'INVOICE' then 'SALE' else 'SALE_RETURN' end;
  if v_sign <> 0 then
    for l in select * from jsonb_array_elements(v_calc->'lines') loop
      perform move_stock((l->>'product_id')::bigint, v_loc, v_sign * (l->>'qty')::numeric, v_mtype, v_no);
    end loop;
  end if;

  if v_src.id is not null then
    if (v_src.type, v_type) in (('QUOTE','ORDER'),('QUOTE','INVOICE'),('ORDER','INVOICE')) then
      update sales_docs set status = 'CONVERTED', updated_at = now() where id = v_src.id;
    end if;
    if v_src.type = 'INVOICE' and v_type = 'RETURN' then
      v_credit := least(v_doc.total, greatest(v_src.total - v_src.paid - v_src.credited, 0));
      if v_credit > 0 then
        update sales_docs set credited = credited + v_credit, updated_at = now() where id = v_src.id;
      end if;
    end if;
  end if;

  if jsonb_array_length(coalesce(p->'payments', '[]')) > 0 then
    if v_type <> 'INVOICE' then raise exception 'Payments can only be taken on invoices'; end if;
    v_remaining := v_doc.total;
    for pay in select * from jsonb_array_elements(p->'payments') loop
      v_applied := round(least((pay->>'amount')::numeric, v_remaining), 2);
      continue when v_applied <= 0;
      v_remaining := v_remaining - v_applied;
      perform create_receipt(jsonb_build_object(
        'customer_id', v_cust, 'location_id', v_loc, 'paymode_id', pay->'paymode_id', 'amount', v_applied,
        'reference', pay->>'reference', 'cheque_no', pay->>'cheque_no', 'session_id', p_session,
        'allocations', jsonb_build_array(jsonb_build_object('doc_id', v_doc.id, 'amount', v_applied))));
    end loop;
  end if;

  select * into v_doc from sales_docs where id = v_doc.id;
  return v_doc;
end $$;

/** Edit an OPEN quote or order (invoices are never edited: void and re-issue). */
create or replace function update_sales_doc(p_id bigint, p jsonb) returns sales_docs
language plpgsql security definer set search_path = public as $$
declare v_doc sales_docs%rowtype; v_calc jsonb;
begin
  select * into v_doc from sales_docs where id = p_id for update;
  if not found then raise exception 'Document not found'; end if;
  perform assert_can(sales_area(v_doc.type));
  if v_doc.type not in ('QUOTE','ORDER') or v_doc.status <> 'OPEN' then
    raise exception 'Only open quotes and orders can be edited';
  end if;
  if app_role() = 'SALESMAN' and v_doc.user_id <> auth.uid() then raise exception 'Not your document'; end if;
  v_calc := calc_doc(p->'lines', (p->>'discount')::numeric, (select tax_inclusive from settings where id = 1));
  delete from sales_lines where doc_id = p_id;
  insert into sales_lines (doc_id, line_no, product_id, description, qty, price, discount, tax_rate, line_total, cost)
  select p_id, x.line_no, x.product_id, x.description, x.qty, x.price, x.discount, x.tax_rate, x.line_total, x.cost
  from jsonb_to_recordset(v_calc->'lines') as x(line_no int, product_id bigint, description text, qty numeric,
       price numeric, discount numeric, tax_rate numeric, line_total numeric, cost numeric);
  update sales_docs set
    customer_id = coalesce((p->>'customer_id')::bigint, customer_id),
    doc_date = coalesce((p->>'doc_date')::timestamptz, doc_date),
    due_date = case when p ? 'due_date' then (p->>'due_date')::date else due_date end,
    ref_no = p->>'ref_no', notes = p->>'notes',
    subtotal = (v_calc->>'subtotal')::numeric, discount = (v_calc->>'discount')::numeric,
    tax = (v_calc->>'tax')::numeric, total = (v_calc->>'total')::numeric, updated_at = now()
  where id = p_id returning * into v_doc;
  return v_doc;
end $$;

/** Quick convert: copies all lines into a new document of p_type. */
create or replace function convert_sales_doc(p_id bigint, p_type text) returns sales_docs
language plpgsql security definer set search_path = public as $$
declare v_src sales_docs%rowtype;
begin
  select * into v_src from sales_docs where id = p_id;
  if not found then raise exception 'Document not found'; end if;
  return create_sales_doc(jsonb_build_object(
    'type', p_type, 'customer_id', v_src.customer_id, 'location_id', v_src.location_id,
    'source_id', v_src.id, 'ref_no', v_src.ref_no, 'notes', v_src.notes, 'discount', v_src.discount,
    'lines', (select jsonb_agg(jsonb_build_object('product_id', product_id, 'description', description,
               'qty', qty, 'price', price, 'discount', discount) order by line_no)
              from sales_lines where doc_id = p_id)));
end $$;

create or replace function void_sales_doc(p_id bigint, p_reason text default null) returns sales_docs
language plpgsql security definer set search_path = public as $$
declare v_doc sales_docs%rowtype; v_src sales_docs%rowtype; v_children text; v_sign int; l record;
begin
  perform assert_can('void_docs');
  select * into v_doc from sales_docs where id = p_id for update;
  if not found then raise exception 'Document not found'; end if;
  if v_doc.status = 'VOID' then raise exception 'Already void'; end if;
  select string_agg(doc_no, ', ') into v_children from sales_docs where source_id = p_id and status <> 'VOID';
  if v_children is not null then raise exception 'Void the linked documents first: %', v_children; end if;
  if v_doc.type = 'INVOICE' and (v_doc.paid > 0 or v_doc.credited > 0) then
    raise exception 'This invoice has payments or returns. Void those first.';
  end if;

  v_sign := case v_doc.type when 'INVOICE' then 1 when 'RETURN' then -1 else 0 end;
  if v_sign <> 0 then
    for l in select product_id, qty from sales_lines where doc_id = p_id loop
      perform move_stock(l.product_id, v_doc.location_id, v_sign * l.qty, 'VOID', v_doc.doc_no, p_reason);
    end loop;
  end if;

  if v_doc.source_id is not null then
    select * into v_src from sales_docs where id = v_doc.source_id for update;
    if v_src.status = 'CONVERTED' then update sales_docs set status = 'OPEN' where id = v_src.id; end if;
    if v_doc.type = 'RETURN' and v_src.type = 'INVOICE' then
      update sales_docs set credited = greatest(credited - v_doc.total, 0) where id = v_src.id;
    end if;
  end if;

  update sales_docs set status = 'VOID', void_reason = p_reason, updated_at = now() where id = p_id returning * into v_doc;
  return v_doc;
end $$;

-- ---------- Receipts ----------

/** p: {customer_id, location_id?, paymode_id, amount, receipt_date?, bank_id?, reference?, cheque_no?, cheque_date?,
 *      notes?, session_id?, allocations:[{doc_id, amount}]} */
create or replace function create_receipt(p jsonb) returns receipts
language plpgsql security definer set search_path = public as $$
declare
  v_loc bigint := coalesce((p->>'location_id')::bigint, app_location());
  v_cust bigint := (p->>'customer_id')::bigint;
  v_amount numeric := round((p->>'amount')::numeric, 2);
  v_alloc numeric; a jsonb; v_inv sales_docs%rowtype; v_r receipts%rowtype;
begin
  if not (can('receipts') or can('pos')) then perform assert_can('receipts'); end if;
  if v_loc is null then raise exception 'Select a location'; end if;
  if coalesce(v_amount, 0) <= 0 then raise exception 'Amount must be more than 0'; end if;
  select coalesce(sum((x->>'amount')::numeric), 0) into v_alloc from jsonb_array_elements(coalesce(p->'allocations','[]')) x;
  if v_alloc - v_amount > 0.004 then raise exception 'Allocated amount is more than the receipt amount'; end if;

  for a in select * from jsonb_array_elements(coalesce(p->'allocations','[]')) loop
    select * into v_inv from sales_docs where id = (a->>'doc_id')::bigint for update;
    if not found or v_inv.type <> 'INVOICE' or v_inv.status = 'VOID' then raise exception 'Can only allocate to active invoices'; end if;
    if v_inv.customer_id is distinct from v_cust then raise exception '% belongs to another customer', v_inv.doc_no; end if;
    if (a->>'amount')::numeric - (v_inv.total - v_inv.paid - v_inv.credited) > 0.004 then
      raise exception '% outstanding is only %', v_inv.doc_no, v_inv.total - v_inv.paid - v_inv.credited;
    end if;
    update sales_docs set paid = paid + round((a->>'amount')::numeric, 2), updated_at = now() where id = v_inv.id;
  end loop;

  insert into receipts (receipt_no, receipt_date, customer_id, location_id, user_id, paymode_id, bank_id, amount,
                        reference, cheque_no, cheque_date, notes, session_id)
  values (next_doc_no('RECEIPT'), coalesce((p->>'receipt_date')::timestamptz, now()), v_cust, v_loc, auth.uid(),
          (p->>'paymode_id')::bigint, (p->>'bank_id')::bigint, v_amount, p->>'reference', p->>'cheque_no',
          (p->>'cheque_date')::date, p->>'notes', (p->>'session_id')::bigint)
  returning * into v_r;

  insert into receipt_allocations (receipt_id, doc_id, amount)
  select v_r.id, (x->>'doc_id')::bigint, round((x->>'amount')::numeric, 2)
  from jsonb_array_elements(coalesce(p->'allocations','[]')) x;
  return v_r;
end $$;

create or replace function void_receipt(p_id bigint) returns receipts
language plpgsql security definer set search_path = public as $$
declare v_r receipts%rowtype; a record;
begin
  perform assert_can('void_docs');
  select * into v_r from receipts where id = p_id for update;
  if not found then raise exception 'Receipt not found'; end if;
  if v_r.status = 'VOID' then raise exception 'Already void'; end if;
  for a in select doc_id, amount from receipt_allocations where receipt_id = p_id loop
    update sales_docs set paid = greatest(paid - a.amount, 0), updated_at = now() where id = a.doc_id;
  end loop;
  update receipts set status = 'VOID' where id = p_id returning * into v_r;
  return v_r;
end $$;

-- =====================================================================
-- PURCHASE
-- =====================================================================

create or replace function purchase_can_convert(p_from text, p_to text) returns boolean
language sql immutable as $$
  select (p_from, p_to) in (('QUOTE','ORDER'),('ORDER','GRN'),('GRN','RETURN'))
$$;

/** p: {type, supplier_id, location_id?, doc_date?, due_date?, ref_no?, notes?, discount?, source_id?,
 *      update_cost? (default true), lines:[...]}   Purchase prices are always tax-exclusive. */
create or replace function create_purchase_doc(p jsonb) returns purchase_docs
language plpgsql security definer set search_path = public as $$
declare
  v_type text := p->>'type';
  v_loc bigint := coalesce((p->>'location_id')::bigint, app_location());
  v_sup suppliers%rowtype; v_src purchase_docs%rowtype; v_doc purchase_docs%rowtype;
  v_calc jsonb; v_no text; l jsonb; v_credit numeric;
  v_date timestamptz := coalesce((p->>'doc_date')::timestamptz, now());
  v_due date := (p->>'due_date')::date;
begin
  perform assert_can('purchase');
  if v_type not in ('QUOTE','ORDER','GRN','RETURN') then raise exception 'Invalid document type'; end if;
  if v_loc is null then raise exception 'Select a location'; end if;
  select * into v_sup from suppliers where id = (p->>'supplier_id')::bigint;
  if not found then raise exception 'Select a supplier'; end if;

  if p->>'source_id' is not null then
    select * into v_src from purchase_docs where id = (p->>'source_id')::bigint for update;
    if not found then raise exception 'Source document not found'; end if;
    if v_src.status <> 'OPEN' then raise exception '% is %', v_src.doc_no, lower(v_src.status); end if;
    if not purchase_can_convert(v_src.type, v_type) then raise exception 'Cannot create % from %', v_type, v_src.type; end if;
    if v_src.supplier_id <> v_sup.id then raise exception 'Supplier must match the source document'; end if;
  end if;

  v_calc := calc_doc(p->'lines', (p->>'discount')::numeric, false);
  if v_due is null and v_type = 'GRN' and v_sup.terms_days > 0 then
    v_due := (v_date + make_interval(days => v_sup.terms_days))::date;
  end if;

  v_no := next_doc_no('P_' || v_type);
  insert into purchase_docs (doc_no, type, doc_date, due_date, supplier_id, location_id, user_id, source_id,
                             ref_no, notes, subtotal, discount, tax, total)
  values (v_no, v_type, v_date, v_due, v_sup.id, v_loc, auth.uid(), v_src.id, p->>'ref_no', p->>'notes',
          (v_calc->>'subtotal')::numeric, (v_calc->>'discount')::numeric, (v_calc->>'tax')::numeric,
          (v_calc->>'total')::numeric)
  returning * into v_doc;

  insert into purchase_lines (doc_id, line_no, product_id, description, qty, price, discount, tax_rate, line_total, cost)
  select v_doc.id, x.line_no, x.product_id, x.description, x.qty, x.price, x.discount, x.tax_rate, x.line_total,
         round(x.line_total / x.qty, 2)
  from jsonb_to_recordset(v_calc->'lines') as x(line_no int, product_id bigint, description text, qty numeric,
       price numeric, discount numeric, tax_rate numeric, line_total numeric);

  if v_type in ('GRN','RETURN') then
    for l in select * from jsonb_array_elements(v_calc->'lines') loop
      perform move_stock((l->>'product_id')::bigint, v_loc,
                         case when v_type = 'GRN' then 1 else -1 end * (l->>'qty')::numeric,
                         case when v_type = 'GRN' then 'GRN' else 'PURCHASE_RETURN' end, v_no);
      if v_type = 'GRN' and coalesce((p->>'update_cost')::boolean, true) then
        update products set cost_price = round((l->>'line_total')::numeric / (l->>'qty')::numeric, 2), updated_at = now()
        where id = (l->>'product_id')::bigint;
      end if;
    end loop;
  end if;

  if v_src.id is not null then
    if v_src.type in ('QUOTE','ORDER') then update purchase_docs set status = 'CONVERTED' where id = v_src.id; end if;
    if v_src.type = 'GRN' and v_type = 'RETURN' then
      v_credit := least(v_doc.total, greatest(v_src.total - v_src.paid - v_src.credited, 0));
      if v_credit > 0 then update purchase_docs set credited = credited + v_credit where id = v_src.id; end if;
    end if;
  end if;
  return v_doc;
end $$;

create or replace function update_purchase_doc(p_id bigint, p jsonb) returns purchase_docs
language plpgsql security definer set search_path = public as $$
declare v_doc purchase_docs%rowtype; v_calc jsonb;
begin
  perform assert_can('purchase');
  select * into v_doc from purchase_docs where id = p_id for update;
  if not found then raise exception 'Document not found'; end if;
  if v_doc.type not in ('QUOTE','ORDER') or v_doc.status <> 'OPEN' then raise exception 'Only open quotes / orders can be edited'; end if;
  v_calc := calc_doc(p->'lines', (p->>'discount')::numeric, false);
  delete from purchase_lines where doc_id = p_id;
  insert into purchase_lines (doc_id, line_no, product_id, description, qty, price, discount, tax_rate, line_total, cost)
  select p_id, x.line_no, x.product_id, x.description, x.qty, x.price, x.discount, x.tax_rate, x.line_total,
         round(x.line_total / x.qty, 2)
  from jsonb_to_recordset(v_calc->'lines') as x(line_no int, product_id bigint, description text, qty numeric,
       price numeric, discount numeric, tax_rate numeric, line_total numeric);
  update purchase_docs set
    supplier_id = coalesce((p->>'supplier_id')::bigint, supplier_id),
    doc_date = coalesce((p->>'doc_date')::timestamptz, doc_date),
    ref_no = p->>'ref_no', notes = p->>'notes',
    subtotal = (v_calc->>'subtotal')::numeric, discount = (v_calc->>'discount')::numeric,
    tax = (v_calc->>'tax')::numeric, total = (v_calc->>'total')::numeric, updated_at = now()
  where id = p_id returning * into v_doc;
  return v_doc;
end $$;

create or replace function convert_purchase_doc(p_id bigint, p_type text) returns purchase_docs
language plpgsql security definer set search_path = public as $$
declare v_src purchase_docs%rowtype;
begin
  select * into v_src from purchase_docs where id = p_id;
  if not found then raise exception 'Document not found'; end if;
  return create_purchase_doc(jsonb_build_object(
    'type', p_type, 'supplier_id', v_src.supplier_id, 'location_id', v_src.location_id, 'source_id', v_src.id,
    'ref_no', v_src.ref_no, 'discount', v_src.discount,
    'lines', (select jsonb_agg(jsonb_build_object('product_id', product_id, 'description', description,
               'qty', qty, 'price', price, 'discount', discount) order by line_no)
              from purchase_lines where doc_id = p_id)));
end $$;

create or replace function void_purchase_doc(p_id bigint, p_reason text default null) returns purchase_docs
language plpgsql security definer set search_path = public as $$
declare v_doc purchase_docs%rowtype; v_src purchase_docs%rowtype; v_children text; l record;
begin
  perform assert_can('void_docs');
  select * into v_doc from purchase_docs where id = p_id for update;
  if not found then raise exception 'Document not found'; end if;
  if v_doc.status = 'VOID' then raise exception 'Already void'; end if;
  select string_agg(doc_no, ', ') into v_children from purchase_docs where source_id = p_id and status <> 'VOID';
  if v_children is not null then raise exception 'Void the linked documents first: %', v_children; end if;
  if v_doc.paid > 0 or v_doc.credited > 0 then raise exception 'This GRN has payments or returns. Void those first.'; end if;
  if v_doc.type in ('GRN','RETURN') then
    for l in select product_id, qty from purchase_lines where doc_id = p_id loop
      perform move_stock(l.product_id, v_doc.location_id,
                         case when v_doc.type = 'GRN' then -1 else 1 end * l.qty, 'VOID', v_doc.doc_no, p_reason);
    end loop;
  end if;
  if v_doc.source_id is not null then
    select * into v_src from purchase_docs where id = v_doc.source_id for update;
    if v_src.status = 'CONVERTED' then update purchase_docs set status = 'OPEN' where id = v_src.id; end if;
    if v_doc.type = 'RETURN' and v_src.type = 'GRN' then
      update purchase_docs set credited = greatest(credited - v_doc.total, 0) where id = v_src.id;
    end if;
  end if;
  update purchase_docs set status = 'VOID', void_reason = p_reason, updated_at = now() where id = p_id returning * into v_doc;
  return v_doc;
end $$;

/** p: {supplier_id, paymode_id, amount, payment_date?, bank_id?, reference?, cheque_no?, cheque_date?, notes?,
 *      allocations:[{doc_id, amount}]} */
create or replace function create_supplier_payment(p jsonb) returns supplier_payments
language plpgsql security definer set search_path = public as $$
declare
  v_sup bigint := (p->>'supplier_id')::bigint;
  v_amount numeric := round((p->>'amount')::numeric, 2);
  v_alloc numeric; a jsonb; v_grn purchase_docs%rowtype; v_pay supplier_payments%rowtype;
begin
  perform assert_can('payments');
  if coalesce(v_amount, 0) <= 0 then raise exception 'Amount must be more than 0'; end if;
  select coalesce(sum((x->>'amount')::numeric), 0) into v_alloc from jsonb_array_elements(coalesce(p->'allocations','[]')) x;
  if v_alloc - v_amount > 0.004 then raise exception 'Allocated amount is more than the payment amount'; end if;
  for a in select * from jsonb_array_elements(coalesce(p->'allocations','[]')) loop
    select * into v_grn from purchase_docs where id = (a->>'doc_id')::bigint for update;
    if not found or v_grn.type <> 'GRN' or v_grn.status = 'VOID' then raise exception 'Can only allocate to active GRNs'; end if;
    if v_grn.supplier_id <> v_sup then raise exception '% belongs to another supplier', v_grn.doc_no; end if;
    if (a->>'amount')::numeric - (v_grn.total - v_grn.paid - v_grn.credited) > 0.004 then
      raise exception '% outstanding is only %', v_grn.doc_no, v_grn.total - v_grn.paid - v_grn.credited;
    end if;
    update purchase_docs set paid = paid + round((a->>'amount')::numeric, 2), updated_at = now() where id = v_grn.id;
  end loop;
  insert into supplier_payments (payment_no, payment_date, supplier_id, paymode_id, bank_id, amount, reference,
                                 cheque_no, cheque_date, notes, user_id)
  values (next_doc_no('PAYMENT'), coalesce((p->>'payment_date')::timestamptz, now()), v_sup, (p->>'paymode_id')::bigint,
          (p->>'bank_id')::bigint, v_amount, p->>'reference', p->>'cheque_no', (p->>'cheque_date')::date,
          p->>'notes', auth.uid())
  returning * into v_pay;
  insert into payment_allocations (payment_id, doc_id, amount)
  select v_pay.id, (x->>'doc_id')::bigint, round((x->>'amount')::numeric, 2)
  from jsonb_array_elements(coalesce(p->'allocations','[]')) x;
  return v_pay;
end $$;

create or replace function void_supplier_payment(p_id bigint) returns supplier_payments
language plpgsql security definer set search_path = public as $$
declare v_pay supplier_payments%rowtype; a record;
begin
  perform assert_can('void_docs');
  select * into v_pay from supplier_payments where id = p_id for update;
  if not found then raise exception 'Payment not found'; end if;
  if v_pay.status = 'VOID' then raise exception 'Already void'; end if;
  for a in select doc_id, amount from payment_allocations where payment_id = p_id loop
    update purchase_docs set paid = greatest(paid - a.amount, 0) where id = a.doc_id;
  end loop;
  update supplier_payments set status = 'VOID' where id = p_id returning * into v_pay;
  return v_pay;
end $$;

-- =====================================================================
-- STOCK
-- =====================================================================

/** p: {type: ADJUST|STOCKTAKE, location_id?, doc_date?, reason?, notes?,
 *      lines:[{product_id, qty?}  (ADJUST: +/- change) | {product_id, counted_qty} (STOCKTAKE)]} */
create or replace function create_stock_adjustment(p jsonb) returns stock_adjustments
language plpgsql security definer set search_path = public as $$
declare
  v_type text := p->>'type';
  v_loc bigint := coalesce((p->>'location_id')::bigint, app_location());
  v_doc stock_adjustments%rowtype; v_no text; l jsonb; v_sys numeric; v_change numeric;
begin
  perform assert_can('stock');
  if v_type not in ('ADJUST','STOCKTAKE') then raise exception 'Invalid adjustment type'; end if;
  if v_loc is null then raise exception 'Select a location'; end if;
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one product'; end if;
  v_no := next_doc_no(v_type);
  insert into stock_adjustments (doc_no, type, doc_date, location_id, reason, notes, user_id)
  values (v_no, v_type, coalesce((p->>'doc_date')::timestamptz, now()), v_loc, p->>'reason', p->>'notes', auth.uid())
  returning * into v_doc;
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_sys := stock_qty((l->>'product_id')::bigint, v_loc);
    if v_type = 'STOCKTAKE' then
      if l->>'counted_qty' is null then raise exception 'Counted qty is required for every stock take line'; end if;
      v_change := (l->>'counted_qty')::numeric - v_sys;
    else
      v_change := coalesce((l->>'qty')::numeric, 0);
      if v_change = 0 then raise exception 'Adjustment qty cannot be zero'; end if;
    end if;
    insert into stock_adjustment_lines (adjustment_id, product_id, system_qty, counted_qty, qty)
    values (v_doc.id, (l->>'product_id')::bigint, v_sys, (l->>'counted_qty')::numeric, v_change);
    perform move_stock((l->>'product_id')::bigint, v_loc, v_change, v_type, v_no, p->>'reason');
  end loop;
  return v_doc;
end $$;

/** p: {from_location_id, to_location_id, doc_date?, notes?, request_id?, lines:[{product_id, qty}]} */
create or replace function create_stock_transfer(p jsonb) returns stock_transfers
language plpgsql security definer set search_path = public as $$
declare
  v_from bigint := (p->>'from_location_id')::bigint;
  v_to bigint := (p->>'to_location_id')::bigint;
  v_doc stock_transfers%rowtype; v_no text; l jsonb;
begin
  perform assert_can('stock');
  if v_from is null or v_to is null or v_from = v_to then raise exception 'From and To location must be different'; end if;
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one product'; end if;
  v_no := next_doc_no('TRANSFER');
  insert into stock_transfers (doc_no, doc_date, from_location_id, to_location_id, request_id, notes, user_id)
  values (v_no, coalesce((p->>'doc_date')::timestamptz, now()), v_from, v_to, (p->>'request_id')::bigint, p->>'notes', auth.uid())
  returning * into v_doc;
  for l in select * from jsonb_array_elements(p->'lines') loop
    if coalesce((l->>'qty')::numeric, 0) <= 0 then raise exception 'Transfer qty must be more than 0'; end if;
    insert into stock_transfer_lines (transfer_id, product_id, qty) values (v_doc.id, (l->>'product_id')::bigint, (l->>'qty')::numeric);
    perform move_stock((l->>'product_id')::bigint, v_from, -(l->>'qty')::numeric, 'TRANSFER_OUT', v_no);
    perform move_stock((l->>'product_id')::bigint, v_to, (l->>'qty')::numeric, 'TRANSFER_IN', v_no);
  end loop;
  if p->>'request_id' is not null then
    update stock_requests set status = 'TRANSFERRED', transfer_id = v_doc.id where id = (p->>'request_id')::bigint;
  end if;
  return v_doc;
end $$;

/** p: {from_location_id, to_location_id, notes?, lines:[{product_id, qty}]} - any staff may request stock. */
create or replace function create_stock_request(p jsonb) returns stock_requests
language plpgsql security definer set search_path = public as $$
declare v_doc stock_requests%rowtype;
begin
  if not is_active_user() then raise exception 'Not allowed'; end if;
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one product'; end if;
  insert into stock_requests (doc_no, from_location_id, to_location_id, notes, user_id)
  values (next_doc_no('STOCK_REQ'), (p->>'from_location_id')::bigint,
          coalesce((p->>'to_location_id')::bigint, app_location()), p->>'notes', auth.uid())
  returning * into v_doc;
  insert into stock_request_lines (request_id, product_id, qty)
  select v_doc.id, (x->>'product_id')::bigint, (x->>'qty')::numeric from jsonb_array_elements(p->'lines') x;
  return v_doc;
end $$;

-- =====================================================================
-- POS
-- =====================================================================

create or replace function pos_open_session(p_location bigint default null, p_float numeric default 0)
returns cash_sessions
language plpgsql security definer set search_path = public as $$
declare v_loc bigint := coalesce(p_location, app_location()); v_s cash_sessions%rowtype;
begin
  perform assert_can('pos');
  if v_loc is null then raise exception 'Select a location'; end if;
  select * into v_s from cash_sessions where user_id = auth.uid() and location_id = v_loc and status = 'OPEN';
  if found then return v_s; end if;
  insert into cash_sessions (location_id, user_id, opening_float) values (v_loc, auth.uid(), round(coalesce(p_float,0), 2))
  returning * into v_s;
  return v_s;
end $$;

create or replace function pos_cash_movement(p_session bigint, p_type text, p_amount numeric, p_reason text)
returns cash_movements
language plpgsql security definer set search_path = public as $$
declare v_m cash_movements%rowtype;
begin
  perform assert_can('pos');
  if not exists (select 1 from cash_sessions where id = p_session and status = 'OPEN') then raise exception 'Session is not open'; end if;
  insert into cash_movements (session_id, type, amount, reason, user_id)
  values (p_session, p_type, round(p_amount, 2), p_reason, auth.uid()) returning * into v_m;
  return v_m;
end $$;

create or replace function pos_session_summary(p_session bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_s cash_sessions%rowtype; v_cash numeric; v_in numeric; v_out numeric;
begin
  select * into v_s from cash_sessions where id = p_session;
  if not found then raise exception 'Session not found'; end if;
  select coalesce(sum(r.amount), 0) into v_cash
    from receipts r join paymodes pm on pm.id = r.paymode_id
   where r.session_id = p_session and r.status = 'ACTIVE' and pm.is_cash;
  select coalesce(sum(amount) filter (where type = 'IN'), 0), coalesce(sum(amount) filter (where type = 'OUT'), 0)
    into v_in, v_out from cash_movements where session_id = p_session;
  return jsonb_build_object(
    'session', to_jsonb(v_s),
    'invoice_count', (select count(distinct ra.doc_id) from receipt_allocations ra join receipts r on r.id = ra.receipt_id
                       where r.session_id = p_session and r.status = 'ACTIVE'),
    'total_collected', (select coalesce(sum(amount), 0) from receipts where session_id = p_session and status = 'ACTIVE'),
    'by_paymode', (select coalesce(jsonb_agg(x), '[]') from (
                     select pm.code, pm.name, pm.is_cash, sum(r.amount) as amount, count(*) as count
                     from receipts r join paymodes pm on pm.id = r.paymode_id
                     where r.session_id = p_session and r.status = 'ACTIVE'
                     group by pm.code, pm.name, pm.is_cash order by pm.code) x),
    'movements', (select coalesce(jsonb_agg(m order by m.id), '[]') from cash_movements m where m.session_id = p_session),
    'cash_sales', v_cash, 'cash_in', v_in, 'cash_out', v_out,
    'expected_cash', v_s.opening_float + v_cash + v_in - v_out);
end $$;

create or replace function pos_close_session(p_session bigint, p_counted numeric, p_notes text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_sum jsonb;
begin
  perform assert_can('pos');
  if not exists (select 1 from cash_sessions where id = p_session and status = 'OPEN') then raise exception 'Session already closed'; end if;
  v_sum := pos_session_summary(p_session);
  update cash_sessions set status = 'CLOSED', closed_at = now(), expected_cash = (v_sum->>'expected_cash')::numeric,
         counted_cash = round(p_counted, 2), notes = p_notes
   where id = p_session;
  return pos_session_summary(p_session);
end $$;

/** p: {customer_id?, location_id?, discount?, notes?, lines:[...], payments:[{paymode_id, amount, reference?}], held_cart_id?}
 *  Returns {invoice, tendered, change}. Non-cash payments are applied first so cash absorbs the change. */
create or replace function pos_checkout(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_loc bigint := coalesce((p->>'location_id')::bigint, app_location());
  v_session bigint; v_payments jsonb; v_noncash numeric; v_tendered numeric; v_inv sales_docs%rowtype;
begin
  perform assert_can('pos');
  select id into v_session from cash_sessions where user_id = auth.uid() and location_id = v_loc and status = 'OPEN';
  if v_session is null then raise exception 'Open the cash register first'; end if;

  select coalesce(jsonb_agg(x.pay order by x.is_cash), '[]'),
         coalesce(sum((x.pay->>'amount')::numeric) filter (where not x.is_cash), 0),
         coalesce(sum((x.pay->>'amount')::numeric), 0)
    into v_payments, v_noncash, v_tendered
    from (select e as pay, coalesce(pm.is_cash, false) as is_cash
            from jsonb_array_elements(coalesce(p->'payments','[]')) e
            left join paymodes pm on pm.id = (e->>'paymode_id')::bigint) x;

  v_inv := create_sales_doc(
    jsonb_set(jsonb_set(p - 'held_cart_id', '{type}', '"INVOICE"'), '{payments}', v_payments)
      || jsonb_build_object('location_id', v_loc),
    true, v_session);

  if v_noncash - v_inv.total > 0.004 then raise exception 'Card/other payments cannot be more than the bill total'; end if;
  if v_tendered + 0.004 < v_inv.total and v_inv.customer_id is null then
    raise exception 'Payment is less than the total. Select a customer to put the balance on credit.';
  end if;
  if p->>'held_cart_id' is not null then delete from held_carts where id = (p->>'held_cart_id')::bigint; end if;
  return jsonb_build_object('invoice', to_jsonb(v_inv), 'tendered', v_tendered,
                            'change', greatest(v_tendered - v_inv.total, 0));
end $$;

-- =====================================================================
-- ACCOUNTING VOUCHERS & OPENING BALANCES
-- =====================================================================

/** p: {type: PAYMENT|RECEIPT|EXPENSE, voucher_date?, paymode_id?, bank_id?, party_name?, reference?, cheque_no?, notes?,
 *      lines:[{account_id, description?, amount}]} */
create or replace function create_voucher(p jsonb) returns vouchers
language plpgsql security definer set search_path = public as $$
declare v vouchers%rowtype; v_total numeric;
begin
  perform assert_can('vouchers');
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one account line'; end if;
  select round(sum((x->>'amount')::numeric), 2) into v_total from jsonb_array_elements(p->'lines') x;
  if v_total <= 0 then raise exception 'Total must be more than 0'; end if;
  insert into vouchers (voucher_no, type, voucher_date, paymode_id, bank_id, party_name, reference, cheque_no, notes, amount, user_id)
  values (next_doc_no('V_' || (p->>'type')), p->>'type', coalesce((p->>'voucher_date')::timestamptz, now()),
          (p->>'paymode_id')::bigint, (p->>'bank_id')::bigint, p->>'party_name', p->>'reference', p->>'cheque_no',
          p->>'notes', v_total, auth.uid())
  returning * into v;
  insert into voucher_lines (voucher_id, account_id, description, amount)
  select v.id, (x->>'account_id')::bigint, x->>'description', round((x->>'amount')::numeric, 2)
  from jsonb_array_elements(p->'lines') x;
  return v;
end $$;

create or replace function void_voucher(p_id bigint) returns vouchers
language plpgsql security definer set search_path = public as $$
declare v vouchers%rowtype;
begin
  perform assert_can('void_docs');
  update vouchers set status = 'VOID' where id = p_id and status = 'ACTIVE' returning * into v;
  if not found then raise exception 'Voucher not found or already void'; end if;
  return v;
end $$;

/** Carries a customer/supplier balance from the old system as an invoice/GRN without lines. */
create or replace function create_opening_balance(p_party_type text, p_party_id bigint, p_amount numeric, p_as_of date)
returns opening_balances
language plpgsql security definer set search_path = public as $$
declare v_doc_id bigint; v_ob opening_balances%rowtype; v_loc bigint := coalesce(app_location(), (select min(id) from locations));
begin
  perform assert_can('opening_balance');
  if p_amount <= 0 then raise exception 'Amount must be more than 0'; end if;
  if p_party_type = 'CUSTOMER' then
    insert into sales_docs (doc_no, type, doc_date, due_date, customer_id, location_id, user_id, notes, subtotal, total)
    values (next_doc_no('INVOICE'), 'INVOICE', p_as_of, p_as_of, p_party_id, v_loc, auth.uid(), 'Opening balance', p_amount, p_amount)
    returning id into v_doc_id;
  else
    insert into purchase_docs (doc_no, type, doc_date, due_date, supplier_id, location_id, user_id, notes, subtotal, total)
    values (next_doc_no('P_GRN'), 'GRN', p_as_of, p_as_of, p_party_id, v_loc, auth.uid(), 'Opening balance', p_amount, p_amount)
    returning id into v_doc_id;
  end if;
  insert into opening_balances (party_type, party_id, amount, as_of, doc_id, user_id)
  values (p_party_type, p_party_id, p_amount, p_as_of, v_doc_id, auth.uid()) returning * into v_ob;
  return v_ob;
end $$;

-- =====================================================================
-- DASHBOARD & REPORTS
-- =====================================================================

create or replace function dashboard_summary(p_location bigint default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := current_date;
  v_week date := date_trunc('week', current_date)::date;
  v_month date := date_trunc('month', current_date)::date;
begin
  if not is_active_user() then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'sales', (select jsonb_build_object(
        'today', coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_today), 0),
        'week',  coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_week), 0),
        'month', coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_month), 0),
        'today_count', count(*) filter (where doc_date >= v_today and type = 'INVOICE'),
        'month_count', count(*) filter (where doc_date >= v_month and type = 'INVOICE'))
      from sales_docs where type in ('INVOICE','RETURN') and status <> 'VOID' and doc_date >= least(v_week, v_month)
        and (p_location is null or location_id = p_location)),
    'purchase_month', (select coalesce(sum(total), 0) from purchase_docs
        where type = 'GRN' and status <> 'VOID' and doc_date >= v_month and (p_location is null or location_id = p_location)),
    'receivable', (select jsonb_build_object(
        'total', coalesce(sum(total - paid - credited), 0),
        'overdue', coalesce(sum(total - paid - credited) filter (where due_date < v_today), 0))
      from sales_docs where type = 'INVOICE' and status <> 'VOID' and total - paid - credited > 0
        and (p_location is null or location_id = p_location)),
    'payable', (select coalesce(sum(total - paid - credited), 0) from purchase_docs
        where type = 'GRN' and status <> 'VOID' and total - paid - credited > 0),
    'open_orders', (select count(*) from sales_docs where type = 'ORDER' and status = 'OPEN'
        and (p_location is null or location_id = p_location)),
    'low_stock', (select coalesce(jsonb_agg(x), '[]') from (
        select p.id, p.code, p.name, p.min_stock, coalesce(sum(s.qty), 0) as qty
        from products p left join stocks s on s.product_id = p.id and (p_location is null or s.location_id = p_location)
        where p.is_active and p.track_stock
        group by p.id having coalesce(sum(s.qty), 0) <= p.min_stock
        order by coalesce(sum(s.qty), 0) - p.min_stock limit 10) x),
    'sales_by_day', (select coalesce(jsonb_agg(jsonb_build_object('date', d::date, 'total', coalesce(t.total, 0)) order by d), '[]')
        from generate_series(v_today - 29, v_today, interval '1 day') d
        left join (select doc_date::date as day, sum(total) as total from sales_docs
                    where type = 'INVOICE' and status <> 'VOID' and doc_date >= v_today - 29
                      and (p_location is null or location_id = p_location)
                    group by 1) t on t.day = d::date),
    'top_products', (select coalesce(jsonb_agg(x), '[]') from (
        select l.product_id, max(l.description) as name, sum(l.qty) as qty, sum(l.line_total) as amount
        from sales_lines l join sales_docs d on d.id = l.doc_id
        where d.type = 'INVOICE' and d.status <> 'VOID' and d.doc_date >= v_month
          and (p_location is null or d.location_id = p_location)
        group by l.product_id order by sum(l.line_total) desc limit 8) x),
    'top_salesmen', (select coalesce(jsonb_agg(x), '[]') from (
        select pr.full_name as name, count(*) as count, sum(d.total) as amount
        from sales_docs d join profiles pr on pr.id = d.user_id
        where d.type = 'INVOICE' and d.status <> 'VOID' and d.doc_date >= v_month
        group by pr.full_name order by sum(d.total) desc limit 8) x)
  );
end $$;

/** Sales / profit report. p_group: day | product | customer | salesman | category. Net of returns, excl. tax. */
create or replace function report_sales(p_from date, p_to date, p_group text default 'day', p_location bigint default null)
returns table (key text, label text, qty numeric, amount numeric, cost numeric, profit numeric, invoices bigint)
language sql stable security definer set search_path = public as $$
  with lines as (
    select d.id as doc_id, d.type, d.doc_date, d.customer_id, d.user_id, l.product_id,
           case when d.type = 'RETURN' then -1 else 1 end as s,
           l.qty, l.cost,
           -- line amount after doc discount, excluding tax
           l.line_total * case when d.subtotal + d.discount = 0 then 1
                               else (d.total - d.tax) / nullif((select sum(line_total) from sales_lines where doc_id = d.id), 0) end as amt
    from sales_docs d join sales_lines l on l.doc_id = d.id
    where is_active_user() and d.type in ('INVOICE','RETURN') and d.status <> 'VOID'
      and d.doc_date::date between p_from and p_to and (p_location is null or d.location_id = p_location)
  )
  select k.key, k.label, round(sum(s * qty), 3), round(sum(s * amt), 2), round(sum(s * qty * cost), 2),
         round(sum(s * amt) - sum(s * qty * cost), 2),
         count(distinct doc_id) filter (where type = 'INVOICE')
  from lines
  cross join lateral (
    select case p_group
             when 'product'  then product_id::text
             when 'customer' then coalesce(customer_id::text, '0')
             when 'salesman' then user_id::text
             when 'category' then coalesce((select category_id::text from products where id = product_id), '0')
             else to_char(doc_date, 'YYYY-MM-DD') end as key,
           case p_group
             when 'product'  then (select code || ' - ' || name from products where id = product_id)
             when 'customer' then coalesce((select name from customers where id = customer_id), 'Walk-in')
             when 'salesman' then (select full_name from profiles where id = user_id)
             when 'category' then coalesce((select c.name from products p join categories c on c.id = p.category_id where p.id = product_id), 'Uncategorised')
             else to_char(doc_date, 'YYYY-MM-DD') end as label
  ) k
  group by k.key, k.label
  order by case when p_group = 'day' then k.key end, sum(s * amt) desc
$$;

/** Receivable (CUSTOMER) or payable (SUPPLIER) aging by due date. */
create or replace function report_aging(p_kind text default 'CUSTOMER')
returns table (party_id bigint, name text, current_amt numeric, d30 numeric, d60 numeric, d90 numeric, over90 numeric, total numeric)
language sql stable security definer set search_path = public as $$
  with open_docs as (
    select d.customer_id as pid, c.name, coalesce(d.due_date, d.doc_date::date) as due, d.total - d.paid - d.credited as amt
    from sales_docs d join customers c on c.id = d.customer_id
    where p_kind = 'CUSTOMER' and d.type = 'INVOICE' and d.status <> 'VOID' and d.total - d.paid - d.credited > 0.004
    union all
    select d.supplier_id, s.name, coalesce(d.due_date, d.doc_date::date), d.total - d.paid - d.credited
    from purchase_docs d join suppliers s on s.id = d.supplier_id
    where p_kind = 'SUPPLIER' and d.type = 'GRN' and d.status <> 'VOID' and d.total - d.paid - d.credited > 0.004
  )
  select pid, name,
         sum(amt) filter (where current_date - due <= 0),
         sum(amt) filter (where current_date - due between 1 and 30),
         sum(amt) filter (where current_date - due between 31 and 60),
         sum(amt) filter (where current_date - due between 61 and 90),
         sum(amt) filter (where current_date - due > 90),
         sum(amt)
  from open_docs where is_active_user()
  group by pid, name order by sum(amt) desc
$$;

/** Customer statement: invoices, returns and receipts with running balance. */
create or replace function customer_statement(p_customer bigint, p_from date, p_to date)
returns table (tx_date timestamptz, doc_no text, kind text, debit numeric, credit numeric, balance numeric)
language sql stable security definer set search_path = public as $$
  with opening as (
    select coalesce(sum(case when type = 'INVOICE' then total else -total end), 0)
         - coalesce((select sum(amount) from receipts where customer_id = p_customer and status = 'ACTIVE' and receipt_date::date < p_from), 0) as bal
    from sales_docs where customer_id = p_customer and type in ('INVOICE','RETURN') and status <> 'VOID' and doc_date::date < p_from
  ), tx as (
    select doc_date as tx_date, doc_no, type as kind,
           case when type = 'INVOICE' then total else 0 end as debit,
           case when type = 'RETURN' then total else 0 end as credit
    from sales_docs where customer_id = p_customer and type in ('INVOICE','RETURN') and status <> 'VOID'
      and doc_date::date between p_from and p_to
    union all
    select receipt_date, receipt_no, 'RECEIPT', 0, amount from receipts
    where customer_id = p_customer and status = 'ACTIVE' and receipt_date::date between p_from and p_to
  )
  select null::timestamptz, 'OPENING', 'OPENING', null::numeric, null::numeric, bal from opening where is_active_user()
  union all
  select tx_date, doc_no, kind, debit, credit,
         (select bal from opening) + sum(debit - credit) over (order by tx_date, doc_no)
  from tx where is_active_user()
$$;

-- ---------- Triggers ----------

create or replace function trg_price_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.sell_price is distinct from old.sell_price or new.cost_price is distinct from old.cost_price then
    insert into price_changes (product_id, old_sell_price, new_sell_price, old_cost_price, new_cost_price, user_id)
    values (new.id, old.sell_price, new.sell_price, old.cost_price, new.cost_price, auth.uid());
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists products_price_change on products;
create trigger products_price_change before update on products for each row execute function trg_price_change();

/** New Supabase Auth user -> profile (inactive until an admin activates it). The very first user becomes ADMIN. */
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_first boolean := not exists (select 1 from profiles);
  v_user text := lower(coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)));
begin
  if exists (select 1 from profiles where username = v_user) then
    v_user := v_user || '-' || left(new.id::text, 4);
  end if;
  insert into profiles (id, username, full_name, role, is_active, location_id)
  values (new.id,
          v_user,
          coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
          case when v_first then 'ADMIN' else 'SALESMAN' end,
          v_first,
          (select min(id) from locations))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();


-- =====================================================================
-- amoka.retail ERP & POS  |  03 - SECURITY (Row Level Security + permissions)
-- Rules:
--  * Only signed-in, ACTIVE users can read anything.
--  * Master data is edited directly (policies below check the role permission matrix).
--  * Documents, stock and money are NEVER written directly: only through the functions in 02.
--  * Salesmen only see their own sales documents and receipts.
-- =====================================================================

-- ---------- Default permission matrix (edit later from the Users > Roles screen) ----------
insert into role_permissions (area, role)
select a.area, r.role
from (values
  ('settings',        array['ADMIN']),
  ('users',           array['ADMIN']),
  ('masters',         array['ADMIN','ACCOUNTS','MANAGER']),
  ('products',        array['ADMIN','MANAGER','STOREKEEPER']),
  ('prices',          array['ADMIN','ACCOUNTS','MANAGER']),
  ('customers',       array['ADMIN','ACCOUNTS','MANAGER','CASHIER','SALESMAN']),
  ('suppliers',       array['ADMIN','ACCOUNTS','MANAGER','STOREKEEPER']),
  ('stock',           array['ADMIN','MANAGER','STOREKEEPER']),
  ('pos',             array['ADMIN','MANAGER','CASHIER']),
  ('sales_quote',     array['ADMIN','ACCOUNTS','MANAGER','SALESMAN']),
  ('sales_order',     array['ADMIN','ACCOUNTS','MANAGER','SALESMAN']),
  ('sales_invoice',   array['ADMIN','ACCOUNTS','MANAGER','CASHIER','SALESMAN']),
  ('sales_delivery',  array['ADMIN','ACCOUNTS','MANAGER','STOREKEEPER','SALESMAN']),
  ('sales_return',    array['ADMIN','ACCOUNTS','MANAGER','CASHIER','SALESMAN']),
  ('receipts',        array['ADMIN','ACCOUNTS','MANAGER','CASHIER','SALESMAN']),
  ('purchase',        array['ADMIN','ACCOUNTS','MANAGER','STOREKEEPER']),
  ('payments',        array['ADMIN','ACCOUNTS','MANAGER']),
  ('vouchers',        array['ADMIN','ACCOUNTS']),
  ('opening_balance', array['ADMIN','ACCOUNTS']),
  ('void_docs',       array['ADMIN','ACCOUNTS','MANAGER']),
  ('reports',         array['ADMIN','ACCOUNTS','MANAGER']),
  ('web_portal',      array['ADMIN','ACCOUNTS','MANAGER','CASHIER','STOREKEEPER']),
  ('mobile_app',      array['ADMIN','MANAGER','SALESMAN'])
) as a(area, roles)
cross join lateral unnest(a.roles) as r(role)
on conflict do nothing;

-- ---------- Enable RLS everywhere + read policy for active users ----------
do $$
declare t text;
begin
  foreach t in array array[
    'settings','locations','profiles','role_permissions','doc_sequences','currencies','taxes','terms','areas','banks',
    'paymodes','customer_groups','categories','brands','uoms','products','product_images','price_changes','bins',
    'customers','suppliers','customer_prices','supplier_prices','stocks','stock_movements','stock_requests',
    'stock_request_lines','stock_transfers','stock_transfer_lines','stock_adjustments','stock_adjustment_lines',
    'sales_docs','sales_lines','cash_sessions','cash_movements','held_carts','receipts','receipt_allocations',
    'purchase_docs','purchase_lines','supplier_payments','payment_allocations','accounts','vouchers','voucher_lines',
    'opening_balances']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "read_active" on %I', t);
  end loop;

  -- Plain read for everything except the salesman-restricted tables.
  foreach t in array array[
    'settings','locations','profiles','role_permissions','currencies','taxes','terms','areas','banks',
    'paymodes','customer_groups','categories','brands','uoms','products','product_images','bins',
    'customers','suppliers','customer_prices','stocks','stock_requests','stock_request_lines',
    'stock_transfers','stock_transfer_lines','held_carts']
  loop
    execute format('create policy "read_active" on %I for select to authenticated using (is_active_user())', t);
  end loop;

  -- Back-office only tables (not visible to salesmen / cashiers).
  foreach t in array array[
    'price_changes','supplier_prices','stock_movements','stock_adjustments','stock_adjustment_lines',
    'purchase_docs','purchase_lines','supplier_payments','payment_allocations','accounts','vouchers','voucher_lines',
    'opening_balances','cash_sessions','cash_movements','doc_sequences']
  loop
    execute format(
      'create policy "read_active" on %I for select to authenticated using (is_active_user() and app_role() not in (''SALESMAN''))', t);
  end loop;
end $$;

-- Cashiers see their own cash sessions; others with POS rights see all.
drop policy if exists "read_active" on cash_sessions;
create policy "read_active" on cash_sessions for select to authenticated
  using (is_active_user() and (app_role() in ('ADMIN','ACCOUNTS','MANAGER') or user_id = auth.uid()));

-- Sales documents: salesmen see only their own.
create policy "read_active" on sales_docs for select to authenticated
  using (is_active_user() and (app_role() <> 'SALESMAN' or user_id = auth.uid()));
create policy "read_active" on sales_lines for select to authenticated
  using (exists (select 1 from sales_docs d where d.id = doc_id));     -- inherits sales_docs policy
create policy "read_active" on receipts for select to authenticated
  using (is_active_user() and (app_role() <> 'SALESMAN' or user_id = auth.uid()));
create policy "read_active" on receipt_allocations for select to authenticated
  using (exists (select 1 from receipts r where r.id = receipt_id));

-- ---------- Write policies for master data ----------
do $$
declare
  rec record;
begin
  for rec in select * from (values
    ('locations','masters'), ('currencies','masters'), ('taxes','masters'), ('terms','masters'), ('areas','masters'),
    ('banks','masters'), ('paymodes','masters'), ('customer_groups','masters'), ('accounts','vouchers'),
    ('categories','products'), ('brands','products'), ('uoms','products'), ('products','products'),
    ('product_images','products'), ('bins','stock'),
    ('customers','customers'), ('suppliers','suppliers'),
    ('customer_prices','prices'), ('supplier_prices','prices')
  ) as x(tbl, area)
  loop
    execute format('drop policy if exists "insert_perm" on %I', rec.tbl);
    execute format('drop policy if exists "update_perm" on %I', rec.tbl);
    execute format('create policy "insert_perm" on %I for insert to authenticated with check (can(%L))', rec.tbl, rec.area);
    execute format('create policy "update_perm" on %I for update to authenticated using (can(%L)) with check (can(%L))',
                   rec.tbl, rec.area, rec.area);
  end loop;
  -- Price lists and images can also be deleted.
  for rec in select * from (values ('customer_prices','prices'), ('supplier_prices','prices'), ('product_images','products')) as x(tbl, area)
  loop
    execute format('drop policy if exists "delete_perm" on %I', rec.tbl);
    execute format('create policy "delete_perm" on %I for delete to authenticated using (can(%L))', rec.tbl, rec.area);
  end loop;
end $$;

-- Settings & users & role matrix: admin only.
drop policy if exists "update_perm" on settings;
create policy "update_perm" on settings for update to authenticated using (can('settings')) with check (can('settings'));

drop policy if exists "update_perm" on profiles;
create policy "update_perm" on profiles for update to authenticated using (can('users')) with check (can('users'));

drop policy if exists "insert_perm" on role_permissions;
drop policy if exists "delete_perm" on role_permissions;
create policy "insert_perm" on role_permissions for insert to authenticated with check (can('users'));
create policy "delete_perm" on role_permissions for delete to authenticated using (can('users'));

-- Held POS carts: cashier manages own carts.
drop policy if exists "insert_perm" on held_carts;
drop policy if exists "delete_perm" on held_carts;
create policy "insert_perm" on held_carts for insert to authenticated with check (can('pos') and user_id = auth.uid());
create policy "delete_perm" on held_carts for delete to authenticated using (can('pos'));

-- ---------- Function privileges ----------
-- Internal helpers must never be called directly from the apps.
revoke execute on function move_stock(bigint, bigint, numeric, text, text, text) from public, anon, authenticated;
revoke execute on function next_doc_no(text) from public, anon, authenticated;
revoke execute on function create_sales_doc(jsonb, boolean, bigint) from public, anon;
revoke execute on function handle_new_user() from public, anon, authenticated;
revoke execute on function trg_price_change() from public, anon, authenticated;

-- create_sales_doc: apps may only call the public 1-argument form (POS goes through pos_checkout).
create or replace function create_sales_document(p jsonb) returns sales_docs
language sql security definer set search_path = public as $$
  select create_sales_doc(p, false, null)
$$;
revoke execute on function create_sales_doc(jsonb, boolean, bigint) from authenticated;

-- Anonymous visitors get nothing.
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon;


-- =====================================================================
-- amoka.retail ERP & POS  |  04 - STARTER DATA
-- Safe to run more than once. Sample products/customers/suppliers are marked "(sample)" - edit or deactivate them.
-- =====================================================================

insert into settings (id, company_name, address, currency, tax_name, tax_rate, tax_inclusive, receipt_footer, invoice_terms)
values (1, 'AMOKA TRADING PTE LTD', 'Singapore', 'SGD', 'GST', 9, false,
        'Thank you for shopping with amoka.retail!',
        'Goods sold are not returnable after 7 days. Payment by cheque to "AMOKA TRADING PTE LTD".')
on conflict (id) do nothing;

insert into doc_sequences (key, prefix) values
  ('QUOTE','SQ'), ('ORDER','SO'), ('INVOICE','INV'), ('DELIVERY','DO'), ('RETURN','SR'), ('RECEIPT','RC'),
  ('P_QUOTE','PQ'), ('P_ORDER','PO'), ('P_GRN','GRN'), ('P_RETURN','PR'), ('PAYMENT','PV'),
  ('TRANSFER','TR'), ('STOCK_REQ','SRQ'), ('ADJUST','ADJ'), ('STOCKTAKE','STK'),
  ('V_PAYMENT','PAY'), ('V_RECEIPT','RV'), ('V_EXPENSE','EXP')
on conflict (key) do nothing;

insert into locations (code, name) values ('MAIN', 'Main Outlet'), ('WH', 'Warehouse')
on conflict (code) do nothing;

insert into currencies (code, name, rate) values
  ('SGD','Singapore Dollar',1), ('MYR','Malaysian Ringgit',0.29), ('USD','US Dollar',1.30), ('INR','Indian Rupee',0.016)
on conflict (code) do nothing;

insert into taxes (code, name, rate) values ('SR','Standard-rated GST',9), ('ZR','Zero-rated',0), ('ES','Exempt',0)
on conflict (code) do nothing;

insert into terms (code, name, days) values
  ('COD','Cash on delivery',0), ('7D','7 days',7), ('14D','14 days',14), ('30D','30 days',30), ('60D','60 days',60)
on conflict (code) do nothing;

insert into paymodes (code, name, is_cash, sort_order) values
  ('CASH','Cash',true,1), ('NETS','NETS',false,2), ('CARD','Credit / Debit Card',false,3),
  ('PAYNOW','PayNow',false,4), ('CHEQUE','Cheque',false,5), ('BANK','Bank Transfer',false,6)
on conflict (code) do nothing;

insert into customer_groups (code, name, discount_pct) values
  ('RETAIL','Retail',0), ('WHOLESALE','Wholesale',5), ('VIP','VIP',10)
on conflict (code) do nothing;

insert into areas (code, name) values ('NORTH','North'), ('SOUTH','South'), ('EAST','East'), ('WEST','West'), ('CENTRAL','Central')
on conflict (code) do nothing;

insert into uoms (code, name) values
  ('PCS','Pieces'), ('BOX','Box'), ('CTN','Carton'), ('KG','Kilogram'), ('BTL','Bottle'), ('PKT','Packet')
on conflict (code) do nothing;

insert into categories (code, name) values
  ('BEV','Beverages'), ('SNK','Snacks'), ('GRO','Groceries'), ('HH','Household'), ('PC','Personal Care')
on conflict (code) do nothing;

insert into brands (code, name) values ('GEN','Generic'), ('AMK','Amoka Select')
on conflict (code) do nothing;

-- Chart of accounts
insert into accounts (code, name, type) values
  ('1000','Cash in Hand','ASSET'), ('1010','Bank','ASSET'), ('1100','Accounts Receivable','ASSET'),
  ('1200','Inventory','ASSET'), ('2000','Accounts Payable','LIABILITY'), ('2100','GST Payable','LIABILITY'),
  ('3000','Owner''s Capital','EQUITY'), ('4000','Sales','INCOME'), ('4100','Other Income','INCOME'),
  ('5000','Cost of Goods Sold','EXPENSE'), ('6000','Rent','EXPENSE'), ('6100','Salaries','EXPENSE'),
  ('6200','Utilities','EXPENSE'), ('6300','Transport & Fuel','EXPENSE'), ('6400','Marketing','EXPENSE'),
  ('6900','Miscellaneous Expense','EXPENSE')
on conflict (code) do nothing;

-- Sample products
insert into products (code, barcode, name, category_id, uom_id, brand_id, cost_price, sell_price, wholesale_price, min_stock)
select v.code, v.barcode, v.name, c.id, u.id, b.id, v.cost, v.sell, v.wholesale, v.min_stock
from (values
  ('P0001','8888000000011','Mineral Water 500ml','BEV','BTL',0.35,0.80,0.65,48),
  ('P0002','8888000000028','Green Tea 500ml','BEV','BTL',0.90,1.80,1.50,24),
  ('P0003','8888000000035','Orange Juice 1L','BEV','BTL',2.10,3.50,3.00,12),
  ('P0004','8888000000042','Instant Coffee 3in1 (30s)','BEV','PKT',5.20,7.90,6.90,10),
  ('P0005','8888000000059','Potato Chips 150g','SNK','PKT',1.60,2.90,2.40,20),
  ('P0006','8888000000066','Chocolate Bar 50g','SNK','PCS',0.80,1.50,1.20,30),
  ('P0007','8888000000073','Cream Crackers 300g','SNK','PKT',1.90,3.20,2.70,15),
  ('P0008','8888000000080','Jasmine Rice 5kg','GRO','PKT',9.50,13.90,12.50,10),
  ('P0009','8888000000097','Cooking Oil 2L','GRO','BTL',5.40,7.95,7.10,10),
  ('P0010','8888000000103','White Sugar 1kg','GRO','PKT',1.40,2.20,1.90,15),
  ('P0011','8888000000110','Instant Noodles (5 pack)','GRO','PKT',2.30,3.60,3.10,20),
  ('P0012','8888000000127','Dishwashing Liquid 900ml','HH','BTL',2.20,3.90,3.30,10),
  ('P0013','8888000000134','Laundry Detergent 3kg','HH','PKT',9.80,14.50,12.90,6),
  ('P0014','8888000000141','Tissue Box (5 x 200)','HH','PKT',4.50,6.90,5.90,10),
  ('P0015','8888000000158','Shampoo 400ml','PC','BTL',4.20,7.50,6.40,8),
  ('P0016','8888000000165','Toothpaste 160g','PC','PCS',1.70,3.20,2.70,12)
) as v(code, barcode, name, cat, uom, cost, sell, wholesale, min_stock)
join categories c on c.code = v.cat
join uoms u on u.code = v.uom
join brands b on b.code = 'GEN'
order by v.code
on conflict (code) do nothing;

insert into customers (code, name, phone, address, terms_days, credit_limit, group_id, area_id)
select v.code, v.name, v.phone, v.address, v.terms, v.credit, g.id, a.id
from (values
  ('C0001','Sunrise Minimart (sample)','+65 6123 4567','12 Ang Mo Kio Ave 3',30,5000,'WHOLESALE','NORTH'),
  ('C0002','Lucky Provision Shop (sample)','+65 6234 5678','45 Tampines St 21',14,2000,'RETAIL','EAST'),
  ('C0003','Green Leaf Cafe (sample)','+65 6345 6789','8 Jurong West St 52',30,3000,'VIP','WEST')
) as v(code, name, phone, address, terms, credit, grp, area)
join customer_groups g on g.code = v.grp
join areas a on a.code = v.area
order by v.code
on conflict (code) do nothing;

insert into suppliers (code, name, phone, terms_days) values
  ('S0001','Prime Foods Distribution (sample)','+65 6456 7890',30),
  ('S0002','CleanHome Supplies (sample)','+65 6567 8901',45)
on conflict (code) do nothing;

-- Opening stock for sample products (only if no stock exists yet)
insert into stocks (product_id, location_id, qty)
select p.id, l.id, case when l.code = 'MAIN' then greatest(p.min_stock * 2, 20) else greatest(p.min_stock * 5, 50) end
from products p cross join locations l
where not exists (select 1 from stocks)
on conflict do nothing;

-- =====================================================================
-- AFTER RUNNING THIS FILE:
-- 1. Supabase Dashboard -> Authentication -> Users -> "Add user" -> create your admin login
--    (e.g. admin@amoka.retail). The FIRST user created becomes an active ADMIN automatically.
-- 2. Every later user starts as an inactive SALESMAN; activate them and set the role in Web Portal -> Users.
-- =====================================================================


-- =====================================================================
-- amoka.retail ERP & POS  |  05 - Stock request approve / reject
-- Run once in Supabase SQL Editor (after 01-04).
-- =====================================================================

create or replace function set_stock_request_status(p_id bigint, p_status text) returns stock_requests
language plpgsql security definer set search_path = public as $$
declare v stock_requests%rowtype;
begin
  perform assert_can('stock');
  if p_status not in ('APPROVED','REJECTED') then raise exception 'Invalid status'; end if;
  update stock_requests set status = p_status where id = p_id and status in ('OPEN','APPROVED') returning * into v;
  if not found then raise exception 'Request not found or already completed'; end if;
  return v;
end $$;


-- =====================================================================
-- amoka.retail ERP & POS  |  06 - Profiles for existing logins + function privileges
-- Run once in Supabase SQL Editor.
-- =====================================================================

-- 1. Users created in Authentication BEFORE the scripts were run have no profile.
--    Create one for each of them. If there is still no active ADMIN, the oldest login becomes ADMIN.
insert into profiles (id, username, full_name, role, is_active, location_id)
select u.id,
       lower(split_part(u.email, '@', 1)) || case when exists (select 1 from profiles p where p.username = lower(split_part(u.email, '@', 1))) then '-' || left(u.id::text, 4) else '' end,
       split_part(u.email, '@', 1),
       'SALESMAN', false, (select min(id) from locations)
from auth.users u
where not exists (select 1 from profiles p where p.id = u.id);

update profiles set role = 'ADMIN', is_active = true
where not exists (select 1 from profiles where role = 'ADMIN' and is_active)
  and id = (select id from auth.users order by created_at limit 1);

-- 2. Functions: callable only by signed-in users (Postgres grants EXECUTE to PUBLIC by default).
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
-- Internal helpers stay locked even for signed-in users.
revoke execute on function move_stock(bigint, bigint, numeric, text, text, text) from authenticated;
revoke execute on function next_doc_no(text) from authenticated;
revoke execute on function create_sales_doc(jsonb, boolean, bigint) from authenticated;
revoke execute on function handle_new_user() from authenticated;
revoke execute on function trg_price_change() from authenticated;
-- New functions created later follow the same rule.
alter default privileges in schema public revoke execute on functions from public, anon;

-- Check: you should see your login with role ADMIN and is_active = true
select u.email, p.username, p.role, p.is_active from auth.users u join profiles p on p.id = u.id order by u.created_at;


-- =====================================================================
-- amoka.retail ERP & POS  |  07 - Users can always read their own profile; make the owner ADMIN
-- Run once in Supabase SQL Editor.
-- =====================================================================

-- Users must be able to read their own profile even before activation
-- (so the app can show "waiting for activation" instead of "no profile").
drop policy if exists "read_own" on profiles;
create policy "read_own" on profiles for select to authenticated using (id = auth.uid());

-- Make sure every login has a profile.
insert into profiles (id, username, full_name, role, is_active, location_id)
select u.id, lower(split_part(u.email, '@', 1)) || '-' || left(u.id::text, 4), split_part(u.email, '@', 1),
       'SALESMAN', false, (select min(id) from locations)
from auth.users u
where not exists (select 1 from profiles p where p.id = u.id);

-- The owner account is an active ADMIN.
update profiles p set role = 'ADMIN', is_active = true,
       full_name = case when p.full_name = '' then 'Mahendran' else p.full_name end
from auth.users u
where u.id = p.id and lower(u.email) = 'mahenmyfirstweb@gmail.com';

-- Check: your email must show ADMIN / true
select u.email, p.username, p.full_name, p.role, p.is_active
from auth.users u left join profiles p on p.id = u.id
order by u.created_at;


-- =====================================================================
-- amoka.retail ERP & POS  |  08 - Table privileges for signed-in users
-- Newer Supabase projects do not automatically grant table access to the API roles.
-- Signed-in users ("authenticated") get table access here; Row Level Security (file 03)
-- still decides exactly which rows each role may read or change. Anonymous visitors get nothing.
-- Run once in Supabase SQL Editor.
-- =====================================================================

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- Keep internal helpers locked (see file 06).
revoke execute on function move_stock(bigint, bigint, numeric, text, text, text) from authenticated;
revoke execute on function next_doc_no(text) from authenticated;
revoke execute on function create_sales_doc(jsonb, boolean, bigint) from authenticated;
revoke execute on function handle_new_user() from authenticated;
revoke execute on function trg_price_change() from authenticated;

-- Tables created later get the same access.
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;

-- Make the API pick up the changes immediately.
notify pgrst, 'reload schema';

-- Check: every row must show true
select 'profiles readable' as check, has_table_privilege('authenticated', 'public.profiles', 'select') as ok
union all select 'settings readable', has_table_privilege('authenticated', 'public.settings', 'select')
union all select 'my_permissions callable', has_function_privilege('authenticated', 'public.my_permissions()', 'execute')
union all select 'owner is active ADMIN', exists (select 1 from profiles p join auth.users u on u.id = p.id
                                                  where lower(u.email) = 'mahenmyfirstweb@gmail.com' and p.role = 'ADMIN' and p.is_active);


-- =====================================================================
-- amoka.retail ERP & POS  |  09 - Product photo storage (Supabase Storage)
-- Creates a public bucket "product-images". Anyone can view photos (needed for the catalog);
-- only staff with the "products" permission can upload, replace or delete them.
-- Run once in Supabase SQL Editor.
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "product images: public read" on storage.objects;
create policy "product images: public read" on storage.objects
  for select using (bucket_id = 'product-images');

drop policy if exists "product images: staff upload" on storage.objects;
create policy "product images: staff upload" on storage.objects
  for insert to authenticated with check (bucket_id = 'product-images' and public.can('products'));

drop policy if exists "product images: staff update" on storage.objects;
create policy "product images: staff update" on storage.objects
  for update to authenticated using (bucket_id = 'product-images' and public.can('products'));

drop policy if exists "product images: staff delete" on storage.objects;
create policy "product images: staff delete" on storage.objects
  for delete to authenticated using (bucket_id = 'product-images' and public.can('products'));


-- =====================================================================
-- amoka.retail ERP & POS  |  10 - Sales returns (expired/damaged), customer outstanding, reports
-- Run once in Supabase SQL Editor.
-- =====================================================================

-- ---------- Return details ----------
alter table sales_docs add column if not exists restock boolean not null default true;   -- false = expired/damaged, written off
alter table sales_docs add column if not exists return_reason text;                       -- EXPIRED | DAMAGED | WRONG_ITEM | OTHER

-- Which invoices a return's credit was applied to (so a void can undo it exactly).
create table if not exists return_allocations (
  id         bigint generated always as identity primary key,
  return_id  bigint not null references sales_docs(id) on delete cascade,
  doc_id     bigint not null references sales_docs(id),
  amount     numeric(14,2) not null check (amount > 0)
);
alter table return_allocations enable row level security;
drop policy if exists "read_active" on return_allocations;
create policy "read_active" on return_allocations for select to authenticated
  using (exists (select 1 from sales_docs d where d.id = return_id));
grant select on return_allocations to authenticated;

-- ---------- Customer balance ----------
/** What the customer owes: invoices - returns - receipts (all active), optionally as of a date. */
create or replace function customer_outstanding(p_customer bigint, p_as_of date default null) returns numeric
language sql stable security definer set search_path = public as $$
  select case when not is_active_user() then null else
    coalesce((select sum(case when type = 'INVOICE' then total else -total end) from sales_docs
               where customer_id = p_customer and type in ('INVOICE','RETURN') and status <> 'VOID'
                 and (p_as_of is null or doc_date::date <= p_as_of)), 0)
  - coalesce((select sum(amount) from receipts
               where customer_id = p_customer and status = 'ACTIVE'
                 and (p_as_of is null or receipt_date::date <= p_as_of)), 0)
  end
$$;

-- ---------- Sales return ----------
/**
 * p: {customer_id, location_id?, invoice_id?, return_reason, restock (default true), notes?, doc_date?, client_ref?,
 *     lines:[{product_id, qty, price, description?}]}
 * - restock=false (expired/damaged): stock is NOT put back (written off).
 * - The return value is credited to invoice_id first, then to the oldest unpaid invoices.
 *   Anything left stays as customer credit (reduces customer_outstanding).
 */
create or replace function create_sales_return(p jsonb) returns sales_docs
language plpgsql security definer set search_path = public as $$
declare
  v_doc sales_docs%rowtype; v_inv record; v_left numeric; v_apply numeric;
  v_restock boolean := coalesce((p->>'restock')::boolean, true);
  v_invoice bigint := (p->>'invoice_id')::bigint;
  l jsonb;
begin
  perform assert_can('sales_return');
  if p->>'customer_id' is null then raise exception 'Select a customer'; end if;
  if p->>'client_ref' is not null then
    select * into v_doc from sales_docs where client_ref = p->>'client_ref';
    if found then return v_doc; end if;
  end if;
  if v_invoice is not null and not exists (
       select 1 from sales_docs where id = v_invoice and type = 'INVOICE' and status <> 'VOID'
         and customer_id = (p->>'customer_id')::bigint) then
    raise exception 'The selected invoice does not belong to this customer';
  end if;

  v_doc := create_sales_doc(
    (p - 'invoice_id' - 'restock' - 'return_reason' - 'source_id' - 'payments') || jsonb_build_object('type', 'RETURN'),
    false, null);

  update sales_docs set restock = v_restock, return_reason = p->>'return_reason', source_id = v_invoice
   where id = v_doc.id returning * into v_doc;

  -- Expired / damaged: take the stock straight back out (written off).
  if not v_restock then
    for l in select jsonb_build_object('product_id', product_id, 'qty', qty) from sales_lines where doc_id = v_doc.id loop
      perform move_stock((l->>'product_id')::bigint, v_doc.location_id, -(l->>'qty')::numeric, 'WRITE_OFF', v_doc.doc_no,
                         coalesce(p->>'return_reason', 'Return not restocked'));
    end loop;
  end if;

  -- Apply the credit to invoices.
  v_left := v_doc.total;
  for v_inv in
    select id, total - paid - credited as bal from sales_docs
     where customer_id = v_doc.customer_id and type = 'INVOICE' and status <> 'VOID' and total - paid - credited > 0.004
     order by (id = v_invoice) desc, doc_date, id
     for update
  loop
    exit when v_left <= 0.004;
    v_apply := round(least(v_left, v_inv.bal), 2);
    update sales_docs set credited = credited + v_apply, updated_at = now() where id = v_inv.id;
    insert into return_allocations (return_id, doc_id, amount) values (v_doc.id, v_inv.id, v_apply);
    v_left := v_left - v_apply;
  end loop;

  return v_doc;
end $$;

-- Void now understands write-off returns and return allocations.
create or replace function void_sales_doc(p_id bigint, p_reason text default null) returns sales_docs
language plpgsql security definer set search_path = public as $$
declare v_doc sales_docs%rowtype; v_src sales_docs%rowtype; v_children text; v_sign int; l record; a record; v_has_alloc boolean;
begin
  perform assert_can('void_docs');
  select * into v_doc from sales_docs where id = p_id for update;
  if not found then raise exception 'Document not found'; end if;
  if v_doc.status = 'VOID' then raise exception 'Already void'; end if;
  select string_agg(doc_no, ', ') into v_children from sales_docs where source_id = p_id and status <> 'VOID';
  if v_children is not null then raise exception 'Void the linked documents first: %', v_children; end if;
  if v_doc.type = 'INVOICE' and (v_doc.paid > 0 or v_doc.credited > 0) then
    raise exception 'This invoice has payments or returns. Void those first.';
  end if;

  -- Stock: invoices put stock back; returns take it out again (unless it was written off).
  v_sign := case when v_doc.type = 'INVOICE' then 1
                 when v_doc.type = 'RETURN' and v_doc.restock then -1
                 else 0 end;
  if v_sign <> 0 then
    for l in select product_id, qty from sales_lines where doc_id = p_id loop
      perform move_stock(l.product_id, v_doc.location_id, v_sign * l.qty, 'VOID', v_doc.doc_no, p_reason);
    end loop;
  end if;

  v_has_alloc := exists (select 1 from return_allocations where return_id = p_id);
  if v_has_alloc then
    for a in select doc_id, amount from return_allocations where return_id = p_id loop
      update sales_docs set credited = greatest(credited - a.amount, 0), updated_at = now() where id = a.doc_id;
    end loop;
    delete from return_allocations where return_id = p_id;
  end if;

  if v_doc.source_id is not null then
    select * into v_src from sales_docs where id = v_doc.source_id for update;
    if v_src.status = 'CONVERTED' then update sales_docs set status = 'OPEN' where id = v_src.id; end if;
    if v_doc.type = 'RETURN' and v_src.type = 'INVOICE' and not v_has_alloc then   -- older returns (before file 10)
      update sales_docs set credited = greatest(credited - v_doc.total, 0) where id = v_src.id;
    end if;
  end if;

  update sales_docs set status = 'VOID', void_reason = p_reason, updated_at = now() where id = p_id returning * into v_doc;
  return v_doc;
end $$;

-- ---------- Reports ----------
/** Customer outstanding as of a date, optionally for one salesman / area. */
create or replace function report_customer_outstanding(p_as_of date default current_date, p_salesman uuid default null, p_area bigint default null)
returns table (customer_id bigint, code text, name text, phone text, area text, salesman text,
               invoiced numeric, returned numeric, received numeric, balance numeric, overdue numeric, oldest_due date)
language sql stable security definer set search_path = public as $$
  with inv as (
    select customer_id,
           sum(total) filter (where type = 'INVOICE') as invoiced,
           sum(total) filter (where type = 'RETURN') as returned
    from sales_docs
    where type in ('INVOICE','RETURN') and status <> 'VOID' and customer_id is not null and doc_date::date <= p_as_of
    group by customer_id
  ), rec as (
    select customer_id, sum(amount) as received from receipts
    where status = 'ACTIVE' and customer_id is not null and receipt_date::date <= p_as_of group by customer_id
  ), due as (
    select customer_id, sum(total - paid - credited) as overdue, min(due_date) as oldest_due
    from sales_docs
    where type = 'INVOICE' and status <> 'VOID' and total - paid - credited > 0.004 and due_date < p_as_of
    group by customer_id
  )
  select c.id, c.code, c.name, c.phone, a.name, pr.full_name,
         coalesce(inv.invoiced, 0), coalesce(inv.returned, 0), coalesce(rec.received, 0),
         coalesce(inv.invoiced, 0) - coalesce(inv.returned, 0) - coalesce(rec.received, 0),
         coalesce(due.overdue, 0), due.oldest_due
  from customers c
  left join inv on inv.customer_id = c.id
  left join rec on rec.customer_id = c.id
  left join due on due.customer_id = c.id
  left join areas a on a.id = c.area_id
  left join profiles pr on pr.id = c.salesman_id
  where is_active_user()
    and (p_salesman is null or c.salesman_id = p_salesman)
    and (p_area is null or c.area_id = p_area)
    and abs(coalesce(inv.invoiced, 0) - coalesce(inv.returned, 0) - coalesce(rec.received, 0)) > 0.004
  order by 10 desc
$$;

-- Privileges for the new functions.
revoke execute on function customer_outstanding(bigint, date) from public, anon;
revoke execute on function create_sales_return(jsonb) from public, anon;
revoke execute on function report_customer_outstanding(date, uuid, bigint) from public, anon;
grant execute on function customer_outstanding(bigint, date) to authenticated;
grant execute on function create_sales_return(jsonb) to authenticated;
grant execute on function report_customer_outstanding(date, uuid, bigint) to authenticated;
grant execute on function void_sales_doc(bigint, text) to authenticated;

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  11 - Prices include GST; GST not shown on documents
-- Run once in Supabase SQL Editor.
-- =====================================================================

-- show_tax = false: invoices / receipts / screens show only the Total (no GST line, title "INVOICE").
alter table settings add column if not exists show_tax boolean not null default false;
update settings set tax_inclusive = true, show_tax = false where id = 1;

-- When prices include GST, purchase documents are treated the same way (supplier prices include GST too).
-- calc_doc now uses the company setting if it says prices are tax-inclusive.
create or replace function calc_doc(p_lines jsonb, p_discount numeric, p_tax_inclusive boolean)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_rate numeric := (select tax_rate from settings where id = 1);
  v_incl boolean := coalesce(p_tax_inclusive, false) or coalesce((select tax_inclusive from settings where id = 1), false);
  v_lines jsonb := '[]'::jsonb;
  v_gross numeric := 0; v_disc numeric; v_ratio numeric; v_tax numeric := 0; v_net numeric;
  l jsonb; p products%rowtype; v_lt numeric; v_lr numeric; i int := 0;
begin
  if p_lines is null or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one product';
  end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    select * into p from products where id = (l->>'product_id')::bigint;
    if not found then raise exception 'Product % not found', l->>'product_id'; end if;
    if coalesce((l->>'qty')::numeric, 0) <= 0 then raise exception 'Qty must be more than 0 for %', p.name; end if;
    if coalesce((l->>'price')::numeric, 0) < 0 then raise exception 'Price cannot be negative for %', p.name; end if;
    i := i + 1;
    v_lt := round((l->>'qty')::numeric * (l->>'price')::numeric - coalesce((l->>'discount')::numeric, 0), 2);
    v_lr := case when p.taxable then v_rate else 0 end;
    v_gross := v_gross + v_lt;
    v_lines := v_lines || jsonb_build_object(
      'line_no', i, 'product_id', p.id,
      'description', coalesce(nullif(l->>'description', ''), p.name),
      'qty', (l->>'qty')::numeric, 'price', (l->>'price')::numeric,
      'discount', round(coalesce((l->>'discount')::numeric, 0), 2),
      'tax_rate', v_lr, 'line_total', v_lt, 'cost', p.cost_price);
  end loop;

  v_disc := round(least(greatest(coalesce(p_discount, 0), 0), greatest(v_gross, 0)), 2);
  v_ratio := case when v_gross = 0 then 1 else (v_gross - v_disc) / v_gross end;
  select coalesce(sum(case when v_incl
           then (x->>'line_total')::numeric * v_ratio * (x->>'tax_rate')::numeric / (100 + (x->>'tax_rate')::numeric)
           else (x->>'line_total')::numeric * v_ratio * (x->>'tax_rate')::numeric / 100 end), 0)
    into v_tax from jsonb_array_elements(v_lines) x;
  v_tax := round(v_tax, 2);
  v_net := round(v_gross - v_disc, 2);
  return jsonb_build_object(
    'lines', v_lines, 'discount', v_disc, 'tax', v_tax,
    'subtotal', case when v_incl then v_net - v_tax else v_net end,
    'total', case when v_incl then v_net else v_net + v_tax end);
end $$;

-- Sales report amounts: with GST-inclusive pricing show the full amount customers paid.
-- (GST is still stored per document in sales_docs.tax for your accountant.)

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  12 - Document numbers like IN26-03867 / RE26-02390 / SR26-00206,
--                                  company registration no. on printouts
-- Run once in Supabase SQL Editor.
-- =====================================================================

-- Company registration (UEN / CO REG NO) shown on every invoice & receipt header.
alter table settings add column if not exists reg_no text;

-- Your details as printed on the current receipts (edit any time in Portal -> Master -> Company).
update settings set
  company_name = 'AMOKA TRADING PTE LTD',
  address      = coalesce(nullif(address, 'Singapore'), '11 Tuas Bay Close, West Star #08-01/06'),
  phone        = coalesce(phone, '86003499'),
  reg_no       = coalesce(reg_no, '202300910D')
where id = 1;

-- Prefixes in the same style as your old system.
update doc_sequences set prefix = 'IN'  where key = 'INVOICE';
update doc_sequences set prefix = 'RE'  where key = 'RECEIPT';
update doc_sequences set prefix = 'SR'  where key = 'RETURN';
update doc_sequences set prefix = 'SO'  where key = 'ORDER';
update doc_sequences set prefix = 'SQ'  where key = 'QUOTE';
update doc_sequences set prefix = 'DO'  where key = 'DELIVERY';

/** Number format: PREFIX + 2-digit year + '-' + 5 digits, e.g. IN26-03867. */
create or replace function next_doc_no(p_key text) returns text
language plpgsql security definer set search_path = public as $$
declare v_prefix text; v_no bigint;
begin
  update doc_sequences set next_no = next_no + 1 where key = p_key
    returning prefix, next_no - 1 into v_prefix, v_no;
  if v_prefix is null then
    insert into doc_sequences (key, prefix, next_no) values (p_key, p_key, 2)
      on conflict (key) do update set next_no = doc_sequences.next_no + 1
      returning prefix, next_no - 1 into v_prefix, v_no;
  end if;
  return v_prefix || to_char(now() at time zone 'Asia/Singapore', 'YY') || '-' || lpad(v_no::text, 5, '0');
end $$;
revoke execute on function next_doc_no(text) from public, anon, authenticated;

-- To continue numbering from your old system, set the next number, e.g.:
--   update doc_sequences set next_no = 3868 where key = 'INVOICE';   -- next invoice IN26-03868
--   update doc_sequences set next_no = 2391 where key = 'RECEIPT';   -- next receipt RE26-02391
--   update doc_sequences set next_no = 207  where key = 'RETURN';    -- next return  SR26-00207

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  13 - "Bill to Bill" paymode, selected by default
-- The FIRST paymode (lowest sort order) is the default in the salesman app and on receipts.
-- Change the order any time in Portal -> Master -> Paymode.
-- Run once in Supabase SQL Editor.
-- =====================================================================

insert into paymodes (code, name, is_cash, sort_order)
values ('BTB', 'Bill to Bill', false, 0)
on conflict (code) do update set sort_order = 0, is_active = true;

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  14 - Credit control on invoices
--  * Credit term: a customer with an unpaid invoice past its due date cannot get a new credit invoice.
--    (Cash / 0-day customers: an unpaid invoice is due the same day, so it blocks from the next day.)
--  * Credit limit: outstanding + new credit invoice may not exceed customers.credit_limit (0 = no limit).
--  * Invoices fully paid on the spot, and sales orders, are always allowed.
--  * Roles with "credit_override" (Admin, Manager by default) may still invoice.
-- Run once in Supabase SQL Editor.
-- =====================================================================

insert into role_permissions (area, role) values ('credit_override', 'ADMIN'), ('credit_override', 'MANAGER')
on conflict do nothing;

/**
 * Credit position of a customer. p_new_amount = credit amount of the invoice about to be created.
 * Returns {outstanding, credit_limit, available, overdue_amount, overdue_count, oldest_due, terms_days,
 *          blocked, reason: OVERDUE | LIMIT | null, message}
 */
create or replace function customer_credit_status(p_customer bigint, p_new_amount numeric default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c customers%rowtype;
  v_today date := (now() at time zone 'Asia/Singapore')::date;
  v_out numeric;
  v_over numeric; v_cnt int; v_oldest date;
  v_reason text; v_msg text;
begin
  if not is_active_user() then raise exception 'Not allowed'; end if;
  select * into c from customers where id = p_customer;
  if not found then raise exception 'Customer not found'; end if;

  v_out := coalesce(customer_outstanding(p_customer), 0);
  select coalesce(sum(total - paid - credited), 0), count(*), min(coalesce(due_date, doc_date::date))
    into v_over, v_cnt, v_oldest
    from sales_docs
   where customer_id = p_customer and type = 'INVOICE' and status <> 'VOID'
     and total - paid - credited > 0.004
     and coalesce(due_date, (doc_date at time zone 'Asia/Singapore')::date) < v_today;

  if v_over > 0.004 then
    v_reason := 'OVERDUE';
    v_msg := format('%s has %s overdue invoice(s) totalling $%s (oldest due %s). Credit term is over — collect the payment before creating a new invoice.',
                    c.name, v_cnt, to_char(v_over, 'FM999,999,990.00'), to_char(v_oldest, 'DD/MM/YYYY'));
  elsif c.credit_limit > 0 and v_out + coalesce(p_new_amount, 0) > c.credit_limit + 0.004 then
    v_reason := 'LIMIT';
    v_msg := format('%s has reached the credit limit. Outstanding $%s + this invoice $%s is more than the limit $%s. Collect the payment for further process.',
                    c.name, to_char(v_out, 'FM999,999,990.00'), to_char(coalesce(p_new_amount, 0), 'FM999,999,990.00'),
                    to_char(c.credit_limit, 'FM999,999,990.00'));
  end if;

  return jsonb_build_object(
    'outstanding', v_out,
    'credit_limit', c.credit_limit,
    'available', case when c.credit_limit > 0 then greatest(c.credit_limit - v_out, 0) end,
    'overdue_amount', v_over,
    'overdue_count', v_cnt,
    'oldest_due', v_oldest,
    'terms_days', c.terms_days,
    'blocked', v_reason is not null,
    'reason', v_reason,
    'message', v_msg);
end $$;
revoke execute on function customer_credit_status(bigint, numeric) from public, anon;
grant execute on function customer_credit_status(bigint, numeric) to authenticated;

-- create_sales_doc with the credit check (rest unchanged from file 02).
create or replace function create_sales_doc(p jsonb, p_pos boolean default false, p_session bigint default null)
returns sales_docs
language plpgsql security definer set search_path = public as $$
declare
  v_type text := p->>'type';
  v_loc bigint := coalesce((p->>'location_id')::bigint, app_location());
  v_cust bigint := (p->>'customer_id')::bigint;
  v_src sales_docs%rowtype;
  v_customer customers%rowtype;
  v_set settings%rowtype;
  v_calc jsonb; v_doc sales_docs%rowtype; v_no text;
  v_date timestamptz := coalesce((p->>'doc_date')::timestamptz, now());
  v_due date := (p->>'due_date')::date;
  v_sign int; v_mtype text; l jsonb; pay jsonb;
  v_remaining numeric; v_applied numeric; v_credit numeric;
  v_paying numeric; v_cs jsonb;
begin
  if v_type not in ('QUOTE','ORDER','INVOICE','DELIVERY','RETURN') then raise exception 'Invalid document type'; end if;
  perform assert_can(case when p_pos then 'pos' else sales_area(v_type) end);
  if v_loc is null then raise exception 'Select a location'; end if;
  if v_cust is null and not p_pos then raise exception 'Select a customer'; end if;

  -- Mobile offline sync: same client_ref = same document, never duplicated.
  if p->>'client_ref' is not null then
    select * into v_doc from sales_docs where client_ref = p->>'client_ref';
    if found then return v_doc; end if;
  end if;

  if v_cust is not null then
    select * into v_customer from customers where id = v_cust;
    if not found then raise exception 'Customer not found'; end if;
  end if;

  if p->>'source_id' is not null then
    select * into v_src from sales_docs where id = (p->>'source_id')::bigint for update;
    if not found then raise exception 'Source document not found'; end if;
    if v_src.status <> 'OPEN' then raise exception '% is % and cannot be converted', v_src.doc_no, lower(v_src.status); end if;
    if not sales_can_convert(v_src.type, v_type) then raise exception 'Cannot create % from %', v_type, v_src.type; end if;
    if v_src.customer_id is distinct from v_cust then raise exception 'Customer must match the source document'; end if;
  end if;

  select * into v_set from settings where id = 1;
  v_calc := calc_doc(p->'lines', (p->>'discount')::numeric, v_set.tax_inclusive);
  -- Credit control: only for invoices that are (partly) on credit.
  if v_type = 'INVOICE' and v_cust is not null and not can('credit_override') then
    select coalesce(sum((x->>'amount')::numeric), 0) into v_paying from jsonb_array_elements(coalesce(p->'payments', '[]')) x;
    if (v_calc->>'total')::numeric - v_paying > 0.004 then
      v_cs := customer_credit_status(v_cust, (v_calc->>'total')::numeric - least(v_paying, (v_calc->>'total')::numeric));
      if (v_cs->>'blocked')::boolean then
        raise exception 'CREDIT_BLOCK: %', v_cs->>'message' using errcode = 'P0001';
      end if;
    end if;
  end if;

  if v_due is null and v_type = 'INVOICE' and coalesce(v_customer.terms_days, 0) > 0 then
    v_due := (v_date + make_interval(days => v_customer.terms_days))::date;
  end if;

  v_no := next_doc_no(v_type);
  insert into sales_docs (doc_no, type, doc_date, due_date, customer_id, location_id, user_id, source_id,
                          ref_no, notes, subtotal, discount, tax, total, is_pos, client_ref, signature_url)
  values (v_no, v_type, v_date, v_due, v_cust, v_loc, auth.uid(), v_src.id,
          p->>'ref_no', p->>'notes', (v_calc->>'subtotal')::numeric, (v_calc->>'discount')::numeric,
          (v_calc->>'tax')::numeric, (v_calc->>'total')::numeric, p_pos, p->>'client_ref', p->>'signature_url')
  returning * into v_doc;

  insert into sales_lines (doc_id, line_no, product_id, description, qty, price, discount, tax_rate, line_total, cost)
  select v_doc.id, x.line_no, x.product_id, x.description, x.qty, x.price, x.discount, x.tax_rate, x.line_total, x.cost
  from jsonb_to_recordset(v_calc->'lines') as x(line_no int, product_id bigint, description text, qty numeric,
       price numeric, discount numeric, tax_rate numeric, line_total numeric, cost numeric);

  -- Stock: invoices take stock out, returns put it back.
  v_sign := case v_type when 'INVOICE' then -1 when 'RETURN' then 1 else 0 end;
  v_mtype := case v_type when 'INVOICE' then 'SALE' else 'SALE_RETURN' end;
  if v_sign <> 0 then
    for l in select * from jsonb_array_elements(v_calc->'lines') loop
      perform move_stock((l->>'product_id')::bigint, v_loc, v_sign * (l->>'qty')::numeric, v_mtype, v_no);
    end loop;
  end if;

  if v_src.id is not null then
    if (v_src.type, v_type) in (('QUOTE','ORDER'),('QUOTE','INVOICE'),('ORDER','INVOICE')) then
      update sales_docs set status = 'CONVERTED', updated_at = now() where id = v_src.id;
    end if;
    if v_src.type = 'INVOICE' and v_type = 'RETURN' then
      v_credit := least(v_doc.total, greatest(v_src.total - v_src.paid - v_src.credited, 0));
      if v_credit > 0 then
        update sales_docs set credited = credited + v_credit, updated_at = now() where id = v_src.id;
      end if;
    end if;
  end if;

  if jsonb_array_length(coalesce(p->'payments', '[]')) > 0 then
    if v_type <> 'INVOICE' then raise exception 'Payments can only be taken on invoices'; end if;
    v_remaining := v_doc.total;
    for pay in select * from jsonb_array_elements(p->'payments') loop
      v_applied := round(least((pay->>'amount')::numeric, v_remaining), 2);
      continue when v_applied <= 0;
      v_remaining := v_remaining - v_applied;
      perform create_receipt(jsonb_build_object(
        'customer_id', v_cust, 'location_id', v_loc, 'paymode_id', pay->'paymode_id', 'amount', v_applied,
        'reference', pay->>'reference', 'cheque_no', pay->>'cheque_no', 'session_id', p_session,
        'allocations', jsonb_build_array(jsonb_build_object('doc_id', v_doc.id, 'amount', v_applied))));
    end loop;
  end if;

  select * into v_doc from sales_docs where id = v_doc.id;
  return v_doc;
end $$;

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  15 - Salesman expense claims with receipt photos
--  Salesman: submit claims (date, category, amount, receipt photo); edit/delete while SUBMITTED.
--  Accounts (expense_approve): approve / reject / mark paid; month-end report.
-- Run once in Supabase SQL Editor.
-- =====================================================================

create table if not exists expense_claims (
  id            bigint generated always as identity primary key,
  claim_no      text not null unique,
  user_id       uuid not null references profiles(id) default auth.uid(),
  claim_date    date not null default current_date,
  category      text not null,      -- TOPUP | FUEL | PARKING | STATIONERY | MEALS | PHONE | OTHER
  description   text,
  amount        numeric(14,2) not null check (amount > 0),
  paid_by       text not null default 'CASH',   -- how the salesman paid: CASH | CARD | NETS | PAYNOW
  receipt_path  text,               -- path inside the private "expense-receipts" bucket
  status        text not null default 'SUBMITTED' check (status in ('SUBMITTED','APPROVED','REJECTED','PAID')),
  review_note   text,               -- reject reason / accounts remark
  reviewed_by   uuid references profiles(id),
  reviewed_at   timestamptz,
  paid_ref      text,               -- refund reference (bank transfer / cash voucher no.)
  paid_at       timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists expense_claims_user_date_idx on expense_claims (user_id, claim_date desc);

insert into doc_sequences (key, prefix) values ('CLAIM', 'EC') on conflict (key) do nothing;
insert into role_permissions (area, role) values
  ('expense_approve', 'ADMIN'), ('expense_approve', 'ACCOUNTS'), ('expense_approve', 'MANAGER')
on conflict do nothing;

-- Claim number on insert (EC26-00001)
create or replace function trg_expense_claim_no() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.claim_no is null or new.claim_no = '' then new.claim_no := next_doc_no('CLAIM'); end if;
  new.user_id := coalesce(new.user_id, auth.uid());
  new.status := 'SUBMITTED';
  return new;
end $$;
drop trigger if exists expense_claim_no on expense_claims;
create trigger expense_claim_no before insert on expense_claims for each row execute function trg_expense_claim_no();

-- Owners may only change their own claim while it is SUBMITTED (and cannot change status / review fields).
create or replace function trg_expense_claim_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('amoka.claim_review', true) = 'on' then
    new.updated_at := now();
    return new;
  end if;
  if old.status <> 'SUBMITTED' then raise exception 'This claim is already %, it cannot be changed', lower(old.status); end if;
  new.status := old.status; new.review_note := old.review_note; new.reviewed_by := old.reviewed_by;
  new.reviewed_at := old.reviewed_at; new.paid_ref := old.paid_ref; new.paid_at := old.paid_at;
  new.user_id := old.user_id; new.claim_no := old.claim_no;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists expense_claim_guard on expense_claims;
create trigger expense_claim_guard before update on expense_claims for each row execute function trg_expense_claim_guard();

alter table expense_claims enable row level security;
drop policy if exists "claims_read" on expense_claims;
drop policy if exists "claims_insert" on expense_claims;
drop policy if exists "claims_update" on expense_claims;
drop policy if exists "claims_delete" on expense_claims;
create policy "claims_read" on expense_claims for select to authenticated
  using (is_active_user() and (user_id = auth.uid() or can('expense_approve')));
create policy "claims_insert" on expense_claims for insert to authenticated
  with check (is_active_user() and user_id = auth.uid());
create policy "claims_update" on expense_claims for update to authenticated
  using (user_id = auth.uid() and status = 'SUBMITTED') with check (user_id = auth.uid());
create policy "claims_delete" on expense_claims for delete to authenticated
  using (user_id = auth.uid() and status = 'SUBMITTED');
grant select, insert, update, delete on expense_claims to authenticated;

/** Accounts: approve / reject / mark paid one or many claims. p_status: APPROVED | REJECTED | PAID */
create or replace function review_expense_claims(p_ids bigint[], p_status text, p_note text default null, p_ref text default null)
returns int
language plpgsql security definer set search_path = public as $$
declare v_count int;
begin
  perform assert_can('expense_approve');
  if p_status not in ('APPROVED','REJECTED','PAID') then raise exception 'Invalid status'; end if;
  if p_status = 'REJECTED' and coalesce(trim(p_note), '') = '' then raise exception 'Enter the reason for rejecting'; end if;
  perform set_config('amoka.claim_review', 'on', true);
  update expense_claims set
    status = p_status,
    review_note = coalesce(p_note, review_note),
    reviewed_by = case when p_status in ('APPROVED','REJECTED') then auth.uid() else coalesce(reviewed_by, auth.uid()) end,
    reviewed_at = case when p_status in ('APPROVED','REJECTED') then now() else coalesce(reviewed_at, now()) end,
    paid_ref = case when p_status = 'PAID' then p_ref else paid_ref end,
    paid_at = case when p_status = 'PAID' then now() else paid_at end
  where id = any(p_ids)
    and (p_status <> 'PAID' or status in ('SUBMITTED','APPROVED'))   -- cannot pay a rejected claim
    and status <> 'PAID';
  get diagnostics v_count = row_count;
  perform set_config('amoka.claim_review', 'off', true);
  return v_count;
end $$;
revoke execute on function review_expense_claims(bigint[], text, text, text) from public, anon;
grant execute on function review_expense_claims(bigint[], text, text, text) to authenticated;
revoke execute on function trg_expense_claim_no() from public, anon, authenticated;
revoke execute on function trg_expense_claim_guard() from public, anon, authenticated;

-- ---------- Private storage for receipt photos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('expense-receipts', 'expense-receipts', false, 8388608, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = false;

-- Files are stored as <user id>/<file>. Owner + accounts can view; owner uploads into own folder.
drop policy if exists "expense receipts: read" on storage.objects;
create policy "expense receipts: read" on storage.objects for select to authenticated
  using (bucket_id = 'expense-receipts' and ((storage.foldername(name))[1] = auth.uid()::text or public.can('expense_approve')));
drop policy if exists "expense receipts: upload" on storage.objects;
create policy "expense receipts: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'expense-receipts' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "expense receipts: delete own" on storage.objects;
create policy "expense receipts: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'expense-receipts' and (storage.foldername(name))[1] = auth.uid()::text);

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  16 - Vehicles and diesel / fuel top-ups with proof
-- Run once in Supabase SQL Editor (after file 15).
-- =====================================================================

create table if not exists vehicles (
  id           bigint generated always as identity primary key,
  code         text not null unique,          -- vehicle number, e.g. GBA1234X
  name         text not null,                 -- model / description
  fuel_type    text not null default 'DIESEL',
  assigned_to  uuid references profiles(id),  -- usual driver / salesman
  is_active    boolean not null default true,
  created_at   timestamptz not null default now()
);
alter table vehicles enable row level security;
drop policy if exists "read_active" on vehicles;
drop policy if exists "insert_perm" on vehicles;
drop policy if exists "update_perm" on vehicles;
create policy "read_active" on vehicles for select to authenticated using (is_active_user());
create policy "insert_perm" on vehicles for insert to authenticated with check (can('masters'));
create policy "update_perm" on vehicles for update to authenticated using (can('masters')) with check (can('masters'));
grant select, insert, update on vehicles to authenticated;

create table if not exists fuel_logs (
  id            bigint generated always as identity primary key,
  log_no        text not null unique,
  vehicle_id    bigint not null references vehicles(id),
  user_id       uuid not null references profiles(id) default auth.uid(),
  filled_at     timestamptz not null default now(),
  litres        numeric(10,2) not null check (litres > 0),
  amount        numeric(14,2) not null check (amount >= 0),
  odometer      integer,                       -- km reading at the pump (optional)
  station       text,
  paid_by       text not null default 'COMPANY_CARD',   -- COMPANY_CARD | CASH | CARD | NETS | PAYNOW
  receipt_path  text,                          -- proof photo in "expense-receipts" bucket
  notes         text,
  claim_id      bigint references expense_claims(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists fuel_logs_vehicle_idx on fuel_logs (vehicle_id, filled_at desc);

insert into doc_sequences (key, prefix) values ('FUEL', 'FL') on conflict (key) do nothing;

create or replace function trg_fuel_log_no() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.log_no is null or new.log_no = '' then new.log_no := next_doc_no('FUEL'); end if;
  new.user_id := coalesce(new.user_id, auth.uid());
  return new;
end $$;
drop trigger if exists fuel_log_no on fuel_logs;
create trigger fuel_log_no before insert on fuel_logs for each row execute function trg_fuel_log_no();
revoke execute on function trg_fuel_log_no() from public, anon, authenticated;

alter table fuel_logs enable row level security;
drop policy if exists "fuel_read" on fuel_logs;
drop policy if exists "fuel_insert" on fuel_logs;
drop policy if exists "fuel_update" on fuel_logs;
drop policy if exists "fuel_delete" on fuel_logs;
-- Own entries, or accounts / managers see everything.
create policy "fuel_read" on fuel_logs for select to authenticated
  using (is_active_user() and (user_id = auth.uid() or can('expense_approve')));
create policy "fuel_insert" on fuel_logs for insert to authenticated
  with check (is_active_user() and user_id = auth.uid());
-- Owner may correct / delete own entry within 3 days; accounts any time.
create policy "fuel_update" on fuel_logs for update to authenticated
  using ((user_id = auth.uid() and created_at > now() - interval '3 days') or can('expense_approve'));
create policy "fuel_delete" on fuel_logs for delete to authenticated
  using ((user_id = auth.uid() and created_at > now() - interval '3 days') or can('expense_approve'));
grant select, insert, update, delete on fuel_logs to authenticated;

/** Fuel report per vehicle for a date range: fills, litres, amount, avg price/L, km travelled, km per litre. */
create or replace function report_fuel(p_from date, p_to date)
returns table (vehicle_id bigint, vehicle text, name text, fills bigint, litres numeric, amount numeric,
               avg_price numeric, km numeric, km_per_litre numeric)
language sql stable security definer set search_path = public as $$
  with f as (
    select l.*, lag(l.odometer) over (partition by l.vehicle_id order by l.filled_at) as prev_odo
    from fuel_logs l
  )
  select v.id, v.code, v.name, count(f.id), coalesce(sum(f.litres), 0), coalesce(sum(f.amount), 0),
         case when sum(f.litres) > 0 then round(sum(f.amount) / sum(f.litres), 3) end,
         sum(case when f.odometer is not null and f.prev_odo is not null and f.odometer > f.prev_odo then f.odometer - f.prev_odo end),
         case when sum(case when f.prev_odo is not null and f.odometer > f.prev_odo then f.litres end) > 0
              then round(sum(case when f.odometer is not null and f.prev_odo is not null and f.odometer > f.prev_odo then f.odometer - f.prev_odo end)
                         / sum(case when f.prev_odo is not null and f.odometer > f.prev_odo then f.litres end), 2) end
  from vehicles v
  join f on f.vehicle_id = v.id and (f.filled_at at time zone 'Asia/Singapore')::date between p_from and p_to
  where is_active_user() and (can('expense_approve') or f.user_id = auth.uid())
  group by v.id, v.code, v.name
  order by sum(f.amount) desc
$$;
revoke execute on function report_fuel(date, date) from public, anon;
grant execute on function report_fuel(date, date) to authenticated;

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  17 - Fuel amount optional: average $/L only from top-ups with an amount
-- Run once in Supabase SQL Editor (after file 16).
-- =====================================================================

create or replace function report_fuel(p_from date, p_to date)
returns table (vehicle_id bigint, vehicle text, name text, fills bigint, litres numeric, amount numeric,
               avg_price numeric, km numeric, km_per_litre numeric)
language sql stable security definer set search_path = public as $$
  with f as (
    select l.*, lag(l.odometer) over (partition by l.vehicle_id order by l.filled_at) as prev_odo
    from fuel_logs l
  )
  select v.id, v.code, v.name, count(f.id), coalesce(sum(f.litres), 0), coalesce(sum(f.amount), 0),
         case when sum(f.litres) filter (where f.amount > 0) > 0
              then round(sum(f.amount) filter (where f.amount > 0) / sum(f.litres) filter (where f.amount > 0), 3) end,
         sum(case when f.odometer is not null and f.prev_odo is not null and f.odometer > f.prev_odo then f.odometer - f.prev_odo end),
         case when sum(case when f.prev_odo is not null and f.odometer > f.prev_odo then f.litres end) > 0
              then round(sum(case when f.odometer is not null and f.prev_odo is not null and f.odometer > f.prev_odo then f.odometer - f.prev_odo end)
                         / sum(case when f.prev_odo is not null and f.odometer > f.prev_odo then f.litres end), 2) end
  from vehicles v
  join f on f.vehicle_id = v.id and (f.filled_at at time zone 'Asia/Singapore')::date between p_from and p_to
  where is_active_user() and (can('expense_approve') or f.user_id = auth.uid())
  group by v.id, v.code, v.name
  order by sum(f.litres) desc
$$;

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  18 - Fuel: km driven between top-ups (from odometer readings)
-- For every top-up: previous top-up with an odometer reading (same vehicle, any earlier date),
-- km driven since then, days between, and km per litre (km / litres of this fill).
-- Run once in Supabase SQL Editor (after files 16-17).
-- =====================================================================

create or replace function report_fuel_logs(p_from date, p_to date)
returns table (
  id bigint, log_no text, filled_at timestamptz, vehicle_id bigint, vehicle text, vehicle_name text,
  user_id uuid, driver text, litres numeric, amount numeric, odometer integer, station text, paid_by text,
  claim_id bigint, receipt_path text,
  prev_filled_at timestamptz, prev_odometer integer, km integer, days numeric, km_per_litre numeric
)
language sql stable security definer set search_path = public as $$
  select l.id, l.log_no, l.filled_at, l.vehicle_id, v.code, v.name,
         l.user_id, pr.full_name, l.litres, l.amount, l.odometer, l.station, l.paid_by,
         l.claim_id, l.receipt_path,
         p.filled_at, p.odometer,
         case when l.odometer is not null and p.odometer is not null and l.odometer > p.odometer then l.odometer - p.odometer end,
         case when p.filled_at is not null then round(extract(epoch from (l.filled_at - p.filled_at)) / 86400.0, 1) end,
         case when l.odometer is not null and p.odometer is not null and l.odometer > p.odometer and l.litres > 0
              then round((l.odometer - p.odometer)::numeric / l.litres, 2) end
  from fuel_logs l
  join vehicles v on v.id = l.vehicle_id
  left join profiles pr on pr.id = l.user_id
  left join lateral (
    select x.filled_at, x.odometer from fuel_logs x
    where x.vehicle_id = l.vehicle_id and x.filled_at < l.filled_at and x.odometer is not null
    order by x.filled_at desc limit 1
  ) p on true
  where is_active_user()
    and (can('expense_approve') or l.user_id = auth.uid())
    and (l.filled_at at time zone 'Asia/Singapore')::date between p_from and p_to
  order by v.code, l.filled_at
$$;
revoke execute on function report_fuel_logs(date, date) from public, anon;
grant execute on function report_fuel_logs(date, date) to authenticated;

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  19 - Export stock intake (exporter team -> Singapore warehouse)
--  EXPORTER role: logs in to the portal, sees ONLY stock intake (+ products to pick).
--  Flow: DRAFT -> SUBMITTED (exporter) -> APPROVED (admin: container, date, lot, deductions) -> stock added.
-- Run once in Supabase SQL Editor.
-- =====================================================================

-- ---------- EXPORTER role ----------
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check
  check (role in ('ADMIN','ACCOUNTS','MANAGER','CASHIER','SALESMAN','STOREKEEPER','EXPORTER'));

insert into role_permissions (area, role) values
  ('web_portal', 'EXPORTER'),
  ('stock_intake', 'EXPORTER'), ('stock_intake', 'ADMIN'), ('stock_intake', 'MANAGER'), ('stock_intake', 'STOREKEEPER'),
  ('stock_intake_approve', 'ADMIN'), ('stock_intake_approve', 'MANAGER')
on conflict do nothing;

-- Exporters are NOT "active users" for the rest of the system (no sales, customers, reports, dashboards).
create or replace function is_active_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and is_active and role <> 'EXPORTER')
$$;

-- ...but they can read what the intake screen needs.
do $$
declare t text;
begin
  foreach t in array array['products','categories','uoms','brands','locations','settings','role_permissions'] loop
    execute format('drop policy if exists "exporter_read" on %I', t);
    execute format('create policy "exporter_read" on %I for select to authenticated using (app_role() = ''EXPORTER'')', t);
  end loop;
end $$;

-- ---------- Intake documents ----------
create table if not exists stock_intakes (
  id            bigint generated always as identity primary key,
  intake_no     text not null unique,
  status        text not null default 'DRAFT' check (status in ('DRAFT','SUBMITTED','APPROVED','REJECTED')),
  location_id   bigint references locations(id),     -- receiving warehouse (set on approval)
  ready_date    date not null default current_date,  -- goods ready at exporter
  shipment_ref  text,                                -- exporter's own reference / invoice no.
  container_no  text,
  arrival_date  date,
  lot_no        text,
  notes         text,
  review_note   text,
  created_by    uuid references profiles(id) default auth.uid(),
  submitted_at  timestamptz,
  approved_by   uuid references profiles(id),
  approved_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists stock_intake_lines (
  id             bigint generated always as identity primary key,
  intake_id      bigint not null references stock_intakes(id) on delete cascade,
  line_no        int not null default 0,
  product_id     bigint not null references products(id),
  qty            numeric(14,3) not null default 0 check (qty >= 0),   -- shipped (exporter)
  received_qty   numeric(14,3),                                      -- counted on arrival (admin)
  deduct_qty     numeric(14,3) not null default 0 check (deduct_qty >= 0),
  deduct_reason  text,                                               -- e.g. Customs sample, Damaged, Short
  remarks        text,
  added_qty      numeric(14,3)                                       -- final qty put into stock
);
create index if not exists stock_intake_lines_intake_idx on stock_intake_lines (intake_id);

insert into doc_sequences (key, prefix) values ('INTAKE', 'SI') on conflict (key) do nothing;

alter table stock_intakes enable row level security;
alter table stock_intake_lines enable row level security;
drop policy if exists "intake_read" on stock_intakes;
drop policy if exists "intake_lines_read" on stock_intake_lines;
create policy "intake_read" on stock_intakes for select to authenticated using (can('stock_intake') or is_active_user());
create policy "intake_lines_read" on stock_intake_lines for select to authenticated
  using (exists (select 1 from stock_intakes i where i.id = intake_id));
grant select on stock_intakes, stock_intake_lines to authenticated;

/**
 * Create / update a DRAFT (or REJECTED) intake. p: {id?, ready_date, shipment_ref, notes, lines:[{product_id, qty, remarks}]}
 * Returns the intake row. Use submit_stock_intake to send it for approval.
 */
create or replace function save_stock_intake(p jsonb) returns stock_intakes
language plpgsql security definer set search_path = public as $$
declare v stock_intakes%rowtype;
begin
  perform assert_can('stock_intake');
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one product'; end if;
  if p->>'id' is not null then
    select * into v from stock_intakes where id = (p->>'id')::bigint for update;
    if not found then raise exception 'Intake not found'; end if;
    if v.status not in ('DRAFT','REJECTED') then raise exception 'This intake is % and cannot be changed', lower(v.status); end if;
    update stock_intakes set ready_date = coalesce((p->>'ready_date')::date, ready_date), shipment_ref = p->>'shipment_ref',
           notes = p->>'notes', status = 'DRAFT', updated_at = now()
     where id = v.id returning * into v;
    delete from stock_intake_lines where intake_id = v.id;
  else
    insert into stock_intakes (intake_no, ready_date, shipment_ref, notes)
    values (next_doc_no('INTAKE'), coalesce((p->>'ready_date')::date, current_date), p->>'shipment_ref', p->>'notes')
    returning * into v;
  end if;
  insert into stock_intake_lines (intake_id, line_no, product_id, qty, remarks)
  select v.id, row_number() over (), (x->>'product_id')::bigint, (x->>'qty')::numeric, x->>'remarks'
  from jsonb_array_elements(p->'lines') x
  where coalesce((x->>'qty')::numeric, 0) > 0;
  if not exists (select 1 from stock_intake_lines where intake_id = v.id) then raise exception 'Enter a quantity for at least one product'; end if;
  return v;
end $$;

create or replace function submit_stock_intake(p_id bigint) returns stock_intakes
language plpgsql security definer set search_path = public as $$
declare v stock_intakes%rowtype;
begin
  perform assert_can('stock_intake');
  update stock_intakes set status = 'SUBMITTED', submitted_at = now(), updated_at = now()
   where id = p_id and status in ('DRAFT','REJECTED') returning * into v;
  if not found then raise exception 'Only draft intakes can be submitted'; end if;
  return v;
end $$;

/**
 * Admin approval (one click). p: {location_id, container_no, arrival_date, lot_no, review_note?,
 *   lines:[{id?, product_id, qty?, received_qty, deduct_qty, deduct_reason}]}   (lines without id = extra deduction for a product)
 * Stock added = received_qty - deduct_qty per line (moved into location as INTAKE).
 */
create or replace function approve_stock_intake(p_id bigint, p jsonb) returns stock_intakes
language plpgsql security definer set search_path = public as $$
declare
  v stock_intakes%rowtype; l jsonb; r stock_intake_lines%rowtype; v_loc bigint; v_add numeric;
begin
  perform assert_can('stock_intake_approve');
  select * into v from stock_intakes where id = p_id for update;
  if not found then raise exception 'Intake not found'; end if;
  if v.status <> 'SUBMITTED' then raise exception 'Only submitted intakes can be approved (this one is %)', lower(v.status); end if;
  v_loc := coalesce((p->>'location_id')::bigint, app_location(), (select min(id) from locations));
  if coalesce(trim(p->>'container_no'), '') = '' then raise exception 'Enter the container number'; end if;
  if p->>'arrival_date' is null then raise exception 'Enter the arrival date'; end if;

  -- Apply admin's counts / deductions; extra lines = deductions for products not on the list.
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    if l->>'id' is not null then
      update stock_intake_lines set
        received_qty = coalesce((l->>'received_qty')::numeric, qty),
        deduct_qty = coalesce((l->>'deduct_qty')::numeric, 0),
        deduct_reason = nullif(trim(l->>'deduct_reason'), '')
      where id = (l->>'id')::bigint and intake_id = p_id;
    else
      insert into stock_intake_lines (intake_id, line_no, product_id, qty, received_qty, deduct_qty, deduct_reason, remarks)
      values (p_id, 999, (l->>'product_id')::bigint, 0, 0, coalesce((l->>'deduct_qty')::numeric, 0),
              coalesce(nullif(trim(l->>'deduct_reason'), ''), 'Customs sample'), 'Added at approval');
    end if;
  end loop;

  for r in select * from stock_intake_lines where intake_id = p_id order by line_no, id loop
    v_add := coalesce(r.received_qty, r.qty) - r.deduct_qty;
    update stock_intake_lines set added_qty = v_add where id = r.id;
    if v_add <> 0 then
      perform move_stock(r.product_id, v_loc, v_add, 'INTAKE', v.intake_no,
        concat_ws(' · ', 'Container ' || (p->>'container_no'), 'Lot ' || nullif(p->>'lot_no', ''),
                  case when r.deduct_qty > 0 then format('less %s %s', r.deduct_qty, coalesce(r.deduct_reason, 'deducted')) end));
    end if;
  end loop;

  update stock_intakes set status = 'APPROVED', location_id = v_loc, container_no = trim(p->>'container_no'),
         arrival_date = (p->>'arrival_date')::date, lot_no = nullif(trim(p->>'lot_no'), ''),
         review_note = p->>'review_note', approved_by = auth.uid(), approved_at = now(), updated_at = now()
   where id = p_id returning * into v;
  return v;
end $$;

create or replace function reject_stock_intake(p_id bigint, p_reason text) returns stock_intakes
language plpgsql security definer set search_path = public as $$
declare v stock_intakes%rowtype;
begin
  perform assert_can('stock_intake_approve');
  if coalesce(trim(p_reason), '') = '' then raise exception 'Enter the reason'; end if;
  update stock_intakes set status = 'REJECTED', review_note = p_reason, updated_at = now()
   where id = p_id and status = 'SUBMITTED' returning * into v;
  if not found then raise exception 'Only submitted intakes can be rejected'; end if;
  return v;
end $$;

do $$
declare f text;
begin
  foreach f in array array['save_stock_intake(jsonb)','submit_stock_intake(bigint)','approve_stock_intake(bigint, jsonb)','reject_stock_intake(bigint, text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  20 - Salesman / vehicle live location (while the salesman app is open)
-- Run once in Supabase SQL Editor.
-- =====================================================================

alter table settings add column if not exists track_location boolean not null default true;

create table if not exists device_locations (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references profiles(id) default auth.uid(),
  lat          double precision not null,
  lng          double precision not null,
  accuracy     real,           -- metres
  speed        real,           -- metres / second (if the phone reports it)
  heading      real,
  event        text,           -- PING | ORDER | INVOICE | RECEIPT | FUEL ...
  vehicle_id   bigint references vehicles(id),
  recorded_at  timestamptz not null default now()
);
create index if not exists device_locations_user_time_idx on device_locations (user_id, recorded_at desc);

insert into role_permissions (area, role) values ('track_staff', 'ADMIN'), ('track_staff', 'MANAGER')
on conflict do nothing;

alter table device_locations enable row level security;
drop policy if exists "loc_insert" on device_locations;
drop policy if exists "loc_read" on device_locations;
create policy "loc_insert" on device_locations for insert to authenticated
  with check (is_active_user() and user_id = auth.uid());
create policy "loc_read" on device_locations for select to authenticated
  using (user_id = auth.uid() or can('track_staff'));
grant select, insert on device_locations to authenticated;

/** Latest position of every staff member (admin live map). */
create or replace function latest_locations() returns table (
  user_id uuid, full_name text, role text, lat double precision, lng double precision, accuracy real, speed real,
  event text, recorded_at timestamptz, vehicle text
)
language sql stable security definer set search_path = public as $$
  select distinct on (d.user_id) d.user_id, p.full_name, p.role, d.lat, d.lng, d.accuracy, d.speed, d.event, d.recorded_at,
         coalesce(v.code, (select v2.code from vehicles v2 where v2.assigned_to = d.user_id and v2.is_active limit 1))
  from device_locations d
  join profiles p on p.id = d.user_id
  left join vehicles v on v.id = d.vehicle_id
  where can('track_staff') and d.recorded_at > now() - interval '7 days'
  order by d.user_id, d.recorded_at desc
$$;
revoke execute on function latest_locations() from public, anon;
grant execute on function latest_locations() to authenticated;

-- Keep 90 days of history (run occasionally, or schedule with pg_cron):
--   delete from device_locations where recorded_at < now() - interval '90 days';

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  21 - Stock intake: carton size (pcs per carton) per line
-- Run once in Supabase SQL Editor (after file 19).
-- =====================================================================

alter table stock_intake_lines add column if not exists pcs_per_carton numeric(14,3);

create or replace function save_stock_intake(p jsonb) returns stock_intakes
language plpgsql security definer set search_path = public as $$
declare v stock_intakes%rowtype;
begin
  perform assert_can('stock_intake');
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one product'; end if;
  if p->>'id' is not null then
    select * into v from stock_intakes where id = (p->>'id')::bigint for update;
    if not found then raise exception 'Intake not found'; end if;
    if v.status not in ('DRAFT','REJECTED') then raise exception 'This intake is % and cannot be changed', lower(v.status); end if;
    update stock_intakes set ready_date = coalesce((p->>'ready_date')::date, ready_date), shipment_ref = p->>'shipment_ref',
           notes = p->>'notes', status = 'DRAFT', updated_at = now()
     where id = v.id returning * into v;
    delete from stock_intake_lines where intake_id = v.id;
  else
    insert into stock_intakes (intake_no, ready_date, shipment_ref, notes)
    values (next_doc_no('INTAKE'), coalesce((p->>'ready_date')::date, current_date), p->>'shipment_ref', p->>'notes')
    returning * into v;
  end if;
  insert into stock_intake_lines (intake_id, line_no, product_id, qty, remarks, pcs_per_carton)
  select v.id, row_number() over (), (x->>'product_id')::bigint, (x->>'qty')::numeric, x->>'remarks', nullif((x->>'pcs_per_carton')::numeric, 0)
  from jsonb_array_elements(p->'lines') x
  where coalesce((x->>'qty')::numeric, 0) > 0;
  if not exists (select 1 from stock_intake_lines where intake_id = v.id) then raise exception 'Enter a quantity for at least one product'; end if;
  return v;
end $$;

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  22 - Stock intake "Receive from" (origin, e.g. Madurai / Singapore)
-- Run once in Supabase SQL Editor (after files 19 and 21).
-- =====================================================================

alter table stock_intakes add column if not exists origin text;

create or replace function save_stock_intake(p jsonb) returns stock_intakes
language plpgsql security definer set search_path = public as $$
declare v stock_intakes%rowtype;
begin
  perform assert_can('stock_intake');
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one product'; end if;
  if p->>'id' is not null then
    select * into v from stock_intakes where id = (p->>'id')::bigint for update;
    if not found then raise exception 'Intake not found'; end if;
    if v.status not in ('DRAFT','REJECTED') then raise exception 'This intake is % and cannot be changed', lower(v.status); end if;
    update stock_intakes set ready_date = coalesce((p->>'ready_date')::date, ready_date), shipment_ref = p->>'shipment_ref', origin = nullif(trim(p->>'origin'), ''),
           notes = p->>'notes', status = 'DRAFT', updated_at = now()
     where id = v.id returning * into v;
    delete from stock_intake_lines where intake_id = v.id;
  else
    insert into stock_intakes (intake_no, ready_date, shipment_ref, notes, origin)
    values (next_doc_no('INTAKE'), coalesce((p->>'ready_date')::date, current_date), p->>'shipment_ref', p->>'notes', nullif(trim(p->>'origin'), ''))
    returning * into v;
  end if;
  insert into stock_intake_lines (intake_id, line_no, product_id, qty, remarks, pcs_per_carton)
  select v.id, row_number() over (), (x->>'product_id')::bigint, (x->>'qty')::numeric, x->>'remarks', nullif((x->>'pcs_per_carton')::numeric, 0)
  from jsonb_array_elements(p->'lines') x
  where coalesce((x->>'qty')::numeric, 0) > 0;
  if not exists (select 1 from stock_intake_lines where intake_id = v.id) then raise exception 'Enter a quantity for at least one product'; end if;
  return v;
end $$;

create or replace function approve_stock_intake(p_id bigint, p jsonb) returns stock_intakes
language plpgsql security definer set search_path = public as $$
declare
  v stock_intakes%rowtype; l jsonb; r stock_intake_lines%rowtype; v_loc bigint; v_add numeric;
begin
  perform assert_can('stock_intake_approve');
  select * into v from stock_intakes where id = p_id for update;
  if not found then raise exception 'Intake not found'; end if;
  if v.status <> 'SUBMITTED' then raise exception 'Only submitted intakes can be approved (this one is %)', lower(v.status); end if;
  v_loc := coalesce((p->>'location_id')::bigint, app_location(), (select min(id) from locations));
  if coalesce(trim(p->>'container_no'), '') = '' then raise exception 'Enter the container number'; end if;
  if p->>'arrival_date' is null then raise exception 'Enter the arrival date'; end if;

  -- Apply admin's counts / deductions; extra lines = deductions for products not on the list.
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    if l->>'id' is not null then
      update stock_intake_lines set
        received_qty = coalesce((l->>'received_qty')::numeric, qty),
        deduct_qty = coalesce((l->>'deduct_qty')::numeric, 0),
        deduct_reason = nullif(trim(l->>'deduct_reason'), '')
      where id = (l->>'id')::bigint and intake_id = p_id;
    else
      insert into stock_intake_lines (intake_id, line_no, product_id, qty, received_qty, deduct_qty, deduct_reason, remarks)
      values (p_id, 999, (l->>'product_id')::bigint, 0, 0, coalesce((l->>'deduct_qty')::numeric, 0),
              coalesce(nullif(trim(l->>'deduct_reason'), ''), 'Customs sample'), 'Added at approval');
    end if;
  end loop;

  for r in select * from stock_intake_lines where intake_id = p_id order by line_no, id loop
    v_add := coalesce(r.received_qty, r.qty) - r.deduct_qty;
    update stock_intake_lines set added_qty = v_add where id = r.id;
    if v_add <> 0 then
      perform move_stock(r.product_id, v_loc, v_add, 'INTAKE', v.intake_no,
        concat_ws(' · ', 'Container ' || (p->>'container_no'), 'Lot ' || nullif(p->>'lot_no', ''),
                  case when r.deduct_qty > 0 then format('less %s %s', r.deduct_qty, coalesce(r.deduct_reason, 'deducted')) end));
    end if;
  end loop;

  update stock_intakes set status = 'APPROVED', location_id = v_loc, container_no = trim(p->>'container_no'),
         origin = coalesce(nullif(trim(p->>'origin'), ''), origin),
         arrival_date = (p->>'arrival_date')::date, lot_no = nullif(trim(p->>'lot_no'), ''),
         review_note = p->>'review_note', approved_by = auth.uid(), approved_at = now(), updated_at = now()
   where id = p_id returning * into v;
  return v;
end $$;

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  23 - Export Commercial Invoice & Packing List
--  Prepared by the exporter team (EXPORTER role) in the web portal; admin / manager can see and edit.
--  One row per invoice; goods lines are kept in a jsonb array:
--   [{description, brand, boxes, net_kg, gross_kg, price, basis: 'KG'|'BOX'|'PCS', pcs}]
-- Run once in Supabase SQL Editor.
-- =====================================================================

create table if not exists export_invoices (
  id                 bigint generated always as identity primary key,
  invoice_no         text not null unique,
  invoice_date       date not null default current_date,
  status             text not null default 'DRAFT' check (status in ('DRAFT','FINAL')),
  -- exporter
  exporter_name      text,
  exporter_address   text,
  gst_no             text,
  fssai_no           text,
  ie_code            text,
  lut_no             text,
  other_ref          text,
  -- consignee / buyer
  consignee_name     text,
  consignee_address  text,
  consignee_phone    text,
  buyer              text,
  -- shipment
  country_origin     text default 'INDIA',
  pre_carriage       text,
  place_of_receipt   text,
  port_of_loading    text,
  port_of_discharge  text,
  final_destination  text,
  terms              text,
  currency           text not null default 'INR',
  marks              text,
  first_box          int not null default 1 check (first_box >= 0),
  declaration        text,
  signatory          text,
  -- goods + totals (totals are kept for the list screen)
  lines              jsonb not null default '[]'::jsonb,
  total_boxes        numeric(14,3) not null default 0,
  net_weight         numeric(14,3) not null default 0,
  gross_weight       numeric(14,3) not null default 0,
  total_amount       numeric(16,2) not null default 0,
  created_by         uuid references profiles(id) default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists export_invoices_date_idx on export_invoices (invoice_date desc);

insert into role_permissions (area, role) values
  ('export_invoice', 'EXPORTER'), ('export_invoice', 'ADMIN'), ('export_invoice', 'MANAGER')
on conflict do nothing;

alter table export_invoices enable row level security;
drop policy if exists "export_invoice_read" on export_invoices;
drop policy if exists "export_invoice_insert" on export_invoices;
drop policy if exists "export_invoice_update" on export_invoices;
drop policy if exists "export_invoice_delete" on export_invoices;
create policy "export_invoice_read" on export_invoices for select to authenticated using (can('export_invoice'));
create policy "export_invoice_insert" on export_invoices for insert to authenticated with check (can('export_invoice'));
create policy "export_invoice_update" on export_invoices for update to authenticated using (can('export_invoice')) with check (can('export_invoice'));
create policy "export_invoice_delete" on export_invoices for delete to authenticated using (can('export_invoice') and status = 'DRAFT');
grant select, insert, update, delete on export_invoices to authenticated;


-- =====================================================================
-- amoka.retail ERP & POS  |  24 - Export invoice: saved exporters / consignees / shipment details,
--   running invoice numbers (prefix per exporter) and currency conversion (exchange rate).
-- Run once in Supabase SQL Editor (after 23).
-- =====================================================================

-- Prices on the invoice are typed in INR; for another currency they are divided by exchange_rate
-- (= INR for 1 unit of the invoice currency, e.g. 1 SGD = 64.50 INR).
alter table export_invoices add column if not exists exchange_rate numeric(14,6) not null default 1;
alter table export_invoices drop constraint if exists export_invoices_rate_check;
alter table export_invoices add constraint export_invoices_rate_check check (exchange_rate > 0);
alter table export_invoices add column if not exists invoice_prefix text;

-- Saved details, picked from a list on the invoice. Stored automatically whenever an invoice is saved.
create table if not exists export_masters (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('EXPORTER','CONSIGNEE','SHIPMENT')),
  name        text not null,
  data        jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now(),
  unique (kind, name)
);

alter table export_masters enable row level security;
drop policy if exists "export_masters_all" on export_masters;
create policy "export_masters_all" on export_masters for all to authenticated
  using (can('export_invoice')) with check (can('export_invoice'));
grant select, insert, update, delete on export_masters to authenticated;


-- =====================================================================
-- amoka.retail ERP & POS  |  25 - Export invoice: E-way bill invoice details
--   (place of dispatch / delivery, domestic loading / discharge, vessel, freight term,
--    exporter phone / email, consignee reg. no, exporter bank account)
-- Run once in Supabase SQL Editor (after 23 and 24).
-- =====================================================================

alter table export_invoices
  add column if not exists exporter_phone     text,
  add column if not exists exporter_email     text,
  add column if not exists consignee_reg_no   text,
  add column if not exists delivery_note      text,
  add column if not exists dispatch_from      text,   -- Place of dispatch (address)
  add column if not exists deliver_to         text,   -- Place of delivery (address)
  add column if not exists vessel_voyage      text,
  add column if not exists freight_term       text,
  add column if not exists ew_loading         text,   -- E-way bill: place of loading   (e.g. MADURAI)
  add column if not exists ew_discharge       text,   -- E-way bill: place of discharge (e.g. CHENNAI)
  add column if not exists ew_destination     text,   -- E-way bill: final destination  (e.g. Chennai)
  add column if not exists bank_name          text,
  add column if not exists bank_beneficiary   text,
  add column if not exists bank_account       text,
  add column if not exists bank_branch_ifsc   text;

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  26 - Export invoice: exporter / consignee logos
--   Logo = web address of an image (e.g. /logos/star-lucents.png) or an uploaded image (data URL).
-- Run once in Supabase SQL Editor (after 23-25).
-- =====================================================================

alter table export_invoices
  add column if not exists exporter_logo   text,
  add column if not exists consignee_logo  text;

-- Star Lucents logo (shipped with the web portal) on existing invoices and saved details.
update export_invoices set exporter_logo = '/logos/star-lucents.png'
 where exporter_logo is null and exporter_name ilike 'star lucent%';
update export_invoices set consignee_logo = '/logos/star-lucents.png'
 where consignee_logo is null and consignee_name ilike 'star lucent%';

update export_masters set data = data || '{"exporter_logo": "/logos/star-lucents.png"}'::jsonb
 where kind = 'EXPORTER' and name ilike 'star lucent%' and coalesce(data->>'exporter_logo', '') = '';
update export_masters set data = data || '{"consignee_logo": "/logos/star-lucents.png"}'::jsonb
 where kind = 'CONSIGNEE' and name ilike 'star lucent%' and coalesce(data->>'consignee_logo', '') = '';

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  27 - Export invoices are prepared in Madurai:
--   fill the E-way details (place of loading = MADURAI, also printed as the signing PLACE)
--   on invoices / saved shipment details created before file 25.
-- Run once in Supabase SQL Editor (after 25).
-- =====================================================================

update export_invoices set
  ew_loading     = coalesce(nullif(trim(ew_loading), ''), 'MADURAI'),
  ew_discharge   = coalesce(nullif(trim(ew_discharge), ''), 'CHENNAI'),
  ew_destination = coalesce(nullif(trim(ew_destination), ''), 'CHENNAI'),
  freight_term   = coalesce(nullif(trim(freight_term), ''), 'C&F')
where coalesce(trim(ew_loading), '') = '';

update export_masters set data = data || jsonb_build_object(
    'ew_loading',     coalesce(nullif(data->>'ew_loading', ''), 'MADURAI'),
    'ew_discharge',   coalesce(nullif(data->>'ew_discharge', ''), 'CHENNAI'),
    'ew_destination', coalesce(nullif(data->>'ew_destination', ''), 'CHENNAI'),
    'freight_term',   coalesce(nullif(data->>'freight_term', ''), 'C&F'))
where kind = 'SHIPMENT' and coalesce(data->>'ew_loading', '') = '';

-- Check: every invoice should now show MADURAI
select invoice_no, ew_loading from export_invoices order by id desc;


-- =====================================================================
-- amoka.retail ERP & POS  |  28 - E-way bill data on export invoices
--   Pincodes, distance, transport / vehicle details for the GST e-way bill (JSON bulk upload now,
--   direct API later) and the generated EWB number / validity printed on the E-way Bill Invoice.
--   HSN codes are kept per goods line (inside the lines json).
-- Run once in Supabase SQL Editor (after 25).
-- =====================================================================

alter table export_invoices
  add column if not exists from_pincode     text,              -- place of dispatch pincode
  add column if not exists to_pincode       text,              -- place of delivery pincode (port / agent)
  add column if not exists trans_distance   int,               -- km
  add column if not exists trans_type       text default '1',  -- 1 Regular, 2 Bill to-Ship to, 3 Bill from-Dispatch from, 4 Both
  add column if not exists trans_mode       text default '1',  -- 1 Road, 2 Rail, 3 Air, 4 Ship
  add column if not exists vehicle_no       text,
  add column if not exists vehicle_type     text default 'R',  -- R Regular, O Over dimensional cargo
  add column if not exists transporter_name text,
  add column if not exists transporter_id   text,              -- transporter GSTIN / TRANSIN
  add column if not exists trans_doc_no     text,              -- LR / RR / AWB / BL no
  add column if not exists trans_doc_date   date,
  add column if not exists ewb_no           text,              -- e-way bill number (12 digits) once generated
  add column if not exists ewb_date         date,
  add column if not exists ewb_valid_upto   date;

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  29 - Direct e-way bill generation (Masters India GSP API)
--   ewb_settings : connection (GSTIN, Masters India login / API key, token) — readable ONLY by the
--                  server function "ewaybill" (service role). The apps never see the password.
--   ewb_log      : every request / response, for checking problems.
--   export_invoices: e-way bill status, PDF link, cancel date.
-- Run once in Supabase SQL Editor (after 28). Then deploy the Edge Function supabase/functions/ewaybill.
-- =====================================================================

create table if not exists ewb_settings (
  id             int primary key default 1 check (id = 1),
  enabled        boolean not null default false,
  provider       text not null default 'MASTERS_INDIA',
  environment    text not null default 'sandbox' check (environment in ('sandbox','production')),
  api_url        text not null default 'https://sandb-api.mastersindia.co',
  gstin          text,
  auth_mode      text not null default 'password' check (auth_mode in ('password','api_key')),
  username       text,
  password       text,
  api_key        text,
  token          text,
  token_expires  timestamptz,
  connected      boolean not null default false,
  last_error     text,
  checked_at     timestamptz,
  updated_at     timestamptz not null default now()
);
alter table ewb_settings enable row level security;          -- no policies: apps cannot read it
revoke all on ewb_settings from anon, authenticated;

create table if not exists ewb_log (
  id          bigint generated always as identity primary key,
  invoice_id  bigint references export_invoices(id) on delete set null,
  action      text not null,          -- TEST | GENERATE | CANCEL | UPDATE_VEHICLE
  ok          boolean not null,
  message     text,
  request     jsonb,
  response    jsonb,
  user_id     uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
alter table ewb_log enable row level security;
drop policy if exists "ewb_log_read" on ewb_log;
create policy "ewb_log_read" on ewb_log for select to authenticated using (can('export_invoice'));
grant select on ewb_log to authenticated;

alter table export_invoices
  add column if not exists ewb_status       text,          -- ACTIVE | CANCELLED
  add column if not exists ewb_pdf_url      text,
  add column if not exists ewb_cancelled_at timestamptz;

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  30 - India warehouse stock (Madurai): purchase intake & release for packing
--   india_items           : own item list (unit, HSN, GST %, minimum stock)
--   india_purchases/_batches : intake = purchase bill; every line is a stock batch (qty, rate without GST, GST)
--   india_releases/_lines    : outtake = stock released for packing
--   india_release_alloc      : FIFO — which purchase batch each released quantity came from (oldest first)
--   Reports: india_stock_balance(as_of) and india_stock_ledger(item, from, to)
-- Permission area "india_stock" (Exporter, Admin, Manager by default).
-- Run once in Supabase SQL Editor.
-- =====================================================================

insert into role_permissions (area, role) values
  ('india_stock', 'EXPORTER'), ('india_stock', 'ADMIN'), ('india_stock', 'MANAGER')
on conflict do nothing;

insert into doc_sequences (key, prefix) values ('IND_PUR', 'IP'), ('IND_REL', 'IR') on conflict (key) do nothing;

-- ---------- Items ----------
create table if not exists india_items (
  id         bigint generated always as identity primary key,
  code       text not null unique,
  name       text not null,
  unit       text not null default 'KG' check (unit in ('KG','PCS','CTN','BAG','BOX','LTR','NOS','PKT')),
  hsn        text,
  gst_rate   numeric(5,2) not null default 0,
  min_stock  numeric(14,3) not null default 0,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------- Intake (purchases) ----------
create table if not exists india_purchases (
  id             bigint generated always as identity primary key,
  doc_no         text not null unique,
  purchase_date  date not null default current_date,
  supplier       text,
  bill_no        text,
  notes          text,
  value          numeric(16,2) not null default 0,   -- without GST
  gst_amount     numeric(16,2) not null default 0,
  total          numeric(16,2) not null default 0,
  created_by     uuid references profiles(id) default auth.uid(),
  created_at     timestamptz not null default now()
);
create table if not exists india_batches (
  id             bigint generated always as identity primary key,
  purchase_id    bigint not null references india_purchases(id) on delete cascade,
  line_no        int not null default 0,
  item_id        bigint not null references india_items(id),
  qty            numeric(14,3) not null check (qty > 0),
  rate           numeric(14,4) not null default 0,     -- per unit, without GST
  value          numeric(16,2) not null default 0,     -- qty x rate (without GST)
  gst_rate       numeric(5,2) not null default 0,
  gst_amount     numeric(16,2) not null default 0,
  total          numeric(16,2) not null default 0,
  remaining_qty  numeric(14,3) not null              -- still available (FIFO)
);
create index if not exists india_batches_item_idx on india_batches (item_id);

-- ---------- Outtake (release for packing) ----------
create table if not exists india_releases (
  id            bigint generated always as identity primary key,
  doc_no        text not null unique,
  release_date  date not null default current_date,
  notes         text,
  value         numeric(16,2) not null default 0,    -- FIFO cost of the released stock (without GST)
  created_by    uuid references profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create table if not exists india_release_lines (
  id          bigint generated always as identity primary key,
  release_id  bigint not null references india_releases(id) on delete cascade,
  line_no     int not null default 0,
  item_id     bigint not null references india_items(id),
  qty         numeric(14,3) not null check (qty > 0),
  value       numeric(16,2) not null default 0,
  remarks     text
);
create table if not exists india_release_alloc (
  id               bigint generated always as identity primary key,
  release_line_id  bigint not null references india_release_lines(id) on delete cascade,
  batch_id         bigint not null references india_batches(id),
  qty              numeric(14,3) not null check (qty > 0),
  rate             numeric(14,4) not null
);
create index if not exists india_release_alloc_batch_idx on india_release_alloc (batch_id);

-- ---------- Security ----------
do $$
declare t text;
begin
  foreach t in array array['india_items','india_purchases','india_batches','india_releases','india_release_lines','india_release_alloc'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "india_read" on %I', t);
    execute format('create policy "india_read" on %I for select to authenticated using (can(''india_stock''))', t);
    execute format('grant select on %I to authenticated', t);
  end loop;
end $$;
-- Items are edited directly; stock documents only through the functions below.
drop policy if exists "india_items_insert" on india_items;
drop policy if exists "india_items_update" on india_items;
create policy "india_items_insert" on india_items for insert to authenticated with check (can('india_stock'));
create policy "india_items_update" on india_items for update to authenticated using (can('india_stock')) with check (can('india_stock'));
grant insert, update on india_items to authenticated;

-- ---------- Intake ----------
/** p: {purchase_date, supplier, bill_no, notes, lines:[{item_id, qty, rate, gst_rate, gst_amount?}]}  gst_amount empty = value x gst_rate % */
create or replace function india_save_purchase(p jsonb) returns india_purchases
language plpgsql security definer set search_path = public as $$
declare v india_purchases%rowtype; l jsonb; i int := 0; v_qty numeric; v_rate numeric; v_val numeric; v_gr numeric; v_gst numeric;
begin
  perform assert_can('india_stock');
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one item'; end if;
  insert into india_purchases (doc_no, purchase_date, supplier, bill_no, notes)
  values (next_doc_no('IND_PUR'), coalesce((p->>'purchase_date')::date, current_date), nullif(trim(p->>'supplier'), ''),
          nullif(trim(p->>'bill_no'), ''), nullif(trim(p->>'notes'), ''))
  returning * into v;
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_qty := coalesce((l->>'qty')::numeric, 0);
    continue when v_qty <= 0;
    if not exists (select 1 from india_items where id = (l->>'item_id')::bigint) then raise exception 'Select the item on every line'; end if;
    i := i + 1;
    v_rate := round(coalesce((l->>'rate')::numeric, 0), 4);
    v_val := round(v_qty * v_rate, 2);
    v_gr := coalesce((l->>'gst_rate')::numeric, 0);
    v_gst := round(coalesce(nullif(l->>'gst_amount', '')::numeric, v_val * v_gr / 100), 2);
    insert into india_batches (purchase_id, line_no, item_id, qty, rate, value, gst_rate, gst_amount, total, remaining_qty)
    values (v.id, i, (l->>'item_id')::bigint, v_qty, v_rate, v_val, v_gr, v_gst, v_val + v_gst, v_qty);
  end loop;
  if i = 0 then raise exception 'Enter a quantity for at least one item'; end if;
  update india_purchases set
    value = (select coalesce(sum(value), 0) from india_batches where purchase_id = v.id),
    gst_amount = (select coalesce(sum(gst_amount), 0) from india_batches where purchase_id = v.id),
    total = (select coalesce(sum(total), 0) from india_batches where purchase_id = v.id)
  where id = v.id returning * into v;
  return v;
end $$;

/** Delete a purchase — only while none of its stock has been released. */
create or replace function india_delete_purchase(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_can('india_stock');
  if exists (select 1 from india_batches b join india_release_alloc a on a.batch_id = b.id where b.purchase_id = p_id) then
    raise exception 'Stock from this purchase has already been released for packing. Delete those releases first.';
  end if;
  delete from india_purchases where id = p_id;
end $$;

-- ---------- Outtake (FIFO) ----------
/** p: {release_date, notes, lines:[{item_id, qty, remarks?}]}  Uses the oldest purchase batches first (bought on or before the release date). */
create or replace function india_save_release(p jsonb) returns india_releases
language plpgsql security definer set search_path = public as $$
declare
  v india_releases%rowtype; l jsonb; i int := 0; v_line bigint; v_need numeric; v_take numeric; v_avail numeric; v_val numeric;
  b record; it india_items%rowtype; v_date date := coalesce((p->>'release_date')::date, current_date);
begin
  perform assert_can('india_stock');
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one item'; end if;
  insert into india_releases (doc_no, release_date, notes)
  values (next_doc_no('IND_REL'), v_date, nullif(trim(p->>'notes'), ''))
  returning * into v;
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_need := coalesce((l->>'qty')::numeric, 0);
    continue when v_need <= 0;
    select * into it from india_items where id = (l->>'item_id')::bigint;
    if not found then raise exception 'Select the item on every line'; end if;
    select coalesce(sum(remaining_qty), 0) into v_avail
      from india_batches bb join india_purchases pp on pp.id = bb.purchase_id
     where bb.item_id = it.id and pp.purchase_date <= v_date;
    if v_avail + 0.0005 < v_need then
      raise exception '% — only % % available on % (asked %)', it.name, rtrim(rtrim(round(v_avail, 3)::text, '0'), '.'), it.unit,
        to_char(v_date, 'DD/MM/YYYY'), rtrim(rtrim(round(v_need, 3)::text, '0'), '.');
    end if;
    i := i + 1;
    insert into india_release_lines (release_id, line_no, item_id, qty, remarks)
    values (v.id, i, it.id, v_need, nullif(trim(l->>'remarks'), '')) returning id into v_line;
    v_val := 0;
    for b in
      select bb.id, bb.remaining_qty, bb.rate
        from india_batches bb join india_purchases pp on pp.id = bb.purchase_id
       where bb.item_id = it.id and bb.remaining_qty > 0 and pp.purchase_date <= v_date
       order by pp.purchase_date, bb.id
       for update of bb
    loop
      exit when v_need <= 0;
      v_take := least(v_need, b.remaining_qty);
      update india_batches set remaining_qty = remaining_qty - v_take where id = b.id;
      insert into india_release_alloc (release_line_id, batch_id, qty, rate) values (v_line, b.id, v_take, b.rate);
      v_val := v_val + v_take * b.rate;
      v_need := v_need - v_take;
    end loop;
    update india_release_lines set value = round(v_val, 2) where id = v_line;
  end loop;
  if i = 0 then raise exception 'Enter a quantity for at least one item'; end if;
  update india_releases set value = (select coalesce(sum(value), 0) from india_release_lines where release_id = v.id)
   where id = v.id returning * into v;
  return v;
end $$;

/** Delete a release: the quantities go back to the purchase batches they came from. */
create or replace function india_delete_release(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  perform assert_can('india_stock');
  for a in select al.batch_id, al.qty from india_release_alloc al join india_release_lines rl on rl.id = al.release_line_id where rl.release_id = p_id loop
    update india_batches set remaining_qty = remaining_qty + a.qty where id = a.batch_id;
  end loop;
  delete from india_releases where id = p_id;
end $$;

-- ---------- Reports ----------
/** Stock of every item on a date (past or future): purchased, released, available qty and FIFO value of what is left. */
create or replace function india_stock_balance(p_as_of date default current_date)
returns table (item_id bigint, code text, name text, unit text, hsn text, min_stock numeric,
               purchased numeric, released numeric, available numeric, value numeric, last_purchase date, last_release date)
language sql stable security definer set search_path = public as $$
  with bt as (
    select b.id, b.item_id, b.qty, b.rate, pp.purchase_date from india_batches b join india_purchases pp on pp.id = b.purchase_id
    where pp.purchase_date <= p_as_of
  ), used as (
    select a.batch_id, sum(a.qty) as qty
    from india_release_alloc a join india_release_lines rl on rl.id = a.release_line_id join india_releases r on r.id = rl.release_id
    where r.release_date <= p_as_of group by a.batch_id
  ), rel as (
    select rl.item_id, sum(rl.qty) as qty, max(r.release_date) as last_date
    from india_release_lines rl join india_releases r on r.id = rl.release_id
    where r.release_date <= p_as_of group by rl.item_id
  )
  select i.id, i.code, i.name, i.unit, i.hsn, i.min_stock,
         coalesce(sum(bt.qty), 0),
         coalesce(max(rel.qty), 0),
         coalesce(sum(bt.qty - coalesce(u.qty, 0)), 0),
         round(coalesce(sum((bt.qty - coalesce(u.qty, 0)) * bt.rate), 0), 2),
         max(bt.purchase_date),
         max(rel.last_date)
  from india_items i
  left join bt on bt.item_id = i.id
  left join used u on u.batch_id = bt.id
  left join rel on rel.item_id = i.id
  where can('india_stock') and (i.is_active or exists (select 1 from india_batches x where x.item_id = i.id))
  group by i.id, i.code, i.name, i.unit, i.hsn, i.min_stock
  order by i.name
$$;

/** Movements of one item with running balance. */
create or replace function india_stock_ledger(p_item bigint, p_from date, p_to date)
returns table (seq bigint, tx_date date, doc_no text, kind text, party text, qty_in numeric, qty_out numeric, rate numeric, value numeric, balance numeric)
language sql stable security definer set search_path = public as $$
  with mv as (
    select pp.purchase_date as d, pp.doc_no, 'IN'::text as kind, concat_ws(' · ', pp.supplier, 'Bill ' || pp.bill_no) as party,
           b.qty as qin, 0::numeric as qout, b.rate, b.value, pp.created_at as ts
    from india_batches b join india_purchases pp on pp.id = b.purchase_id where b.item_id = p_item
    union all
    select r.release_date, r.doc_no, 'OUT', coalesce(rl.remarks, r.notes), 0, rl.qty,
           case when rl.qty > 0 then round(rl.value / rl.qty, 4) end, rl.value, r.created_at
    from india_release_lines rl join india_releases r on r.id = rl.release_id where rl.item_id = p_item
  ), opening as (
    select coalesce(sum(qin - qout), 0) as bal from mv where d < p_from
  )
  select * from (
    select 0::bigint, null::date, 'OPENING', 'OPENING', null, null::numeric, null::numeric, null::numeric, null::numeric, (select bal from opening)
    where can('india_stock')
    union all
    select row_number() over (order by d, ts, doc_no), d, doc_no, kind, party, qin, qout, rate, value,
           (select bal from opening) + sum(qin - qout) over (order by d, ts, doc_no)
    from mv where d between p_from and p_to and can('india_stock')
  ) x order by 1
$$;

do $$
declare f text;
begin
  foreach f in array array['india_save_purchase(jsonb)','india_delete_purchase(bigint)','india_save_release(jsonb)',
                           'india_delete_release(bigint)','india_stock_balance(date)','india_stock_ledger(bigint, date, date)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  31 - India warehouse: stickers & packing covers
--   india_items.category : GOODS | STICKER | COVER
--   sticker / cover details: which product, size, artwork / photo upload, notes
--   Purchase price is optional (enter per piece OR the total); minimum level -> low stock alert.
--   Storage bucket "india-items" for sticker artwork / cover photos.
-- Run once in Supabase SQL Editor (after 30).
-- =====================================================================

alter table india_items add column if not exists category    text not null default 'GOODS';
alter table india_items drop constraint if exists india_items_category_check;
alter table india_items add constraint india_items_category_check check (category in ('GOODS','STICKER','COVER'));
alter table india_items add column if not exists for_product text;     -- which product the sticker / cover is for
alter table india_items add column if not exists size        text;     -- e.g. 10 x 15 cm, 5 kg bag
alter table india_items add column if not exists image_url   text;     -- artwork / photo (storage)
alter table india_items add column if not exists notes       text;

-- Purchase line: price optional — give rate (per unit) OR value (total). Rate is derived from the total.
create or replace function india_save_purchase(p jsonb) returns india_purchases
language plpgsql security definer set search_path = public as $$
declare v india_purchases%rowtype; l jsonb; i int := 0; v_qty numeric; v_rate numeric; v_val numeric; v_gr numeric; v_gst numeric;
begin
  perform assert_can('india_stock');
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one item'; end if;
  insert into india_purchases (doc_no, purchase_date, supplier, bill_no, notes)
  values (next_doc_no('IND_PUR'), coalesce((p->>'purchase_date')::date, current_date), nullif(trim(p->>'supplier'), ''),
          nullif(trim(p->>'bill_no'), ''), nullif(trim(p->>'notes'), ''))
  returning * into v;
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_qty := coalesce((l->>'qty')::numeric, 0);
    continue when v_qty <= 0;
    if not exists (select 1 from india_items where id = (l->>'item_id')::bigint) then raise exception 'Select the item on every line'; end if;
    i := i + 1;
    if nullif(l->>'rate', '') is null and nullif(l->>'value', '') is not null then
      v_val := round((l->>'value')::numeric, 2);
      v_rate := round(v_val / v_qty, 4);
    else
      v_rate := round(coalesce(nullif(l->>'rate', '')::numeric, 0), 4);
      v_val := round(v_qty * v_rate, 2);
    end if;
    v_gr := coalesce(nullif(l->>'gst_rate', '')::numeric, 0);
    v_gst := round(coalesce(nullif(l->>'gst_amount', '')::numeric, v_val * v_gr / 100), 2);
    insert into india_batches (purchase_id, line_no, item_id, qty, rate, value, gst_rate, gst_amount, total, remaining_qty)
    values (v.id, i, (l->>'item_id')::bigint, v_qty, v_rate, v_val, v_gr, v_gst, v_val + v_gst, v_qty);
  end loop;
  if i = 0 then raise exception 'Enter a quantity for at least one item'; end if;
  update india_purchases set
    value = (select coalesce(sum(value), 0) from india_batches where purchase_id = v.id),
    gst_amount = (select coalesce(sum(gst_amount), 0) from india_batches where purchase_id = v.id),
    total = (select coalesce(sum(total), 0) from india_batches where purchase_id = v.id)
  where id = v.id returning * into v;
  return v;
end $$;

-- Balance now also returns category / product / size / image and a low-stock flag.
drop function if exists india_stock_balance(date);
create or replace function india_stock_balance(p_as_of date default current_date)
returns table (item_id bigint, code text, name text, unit text, hsn text, min_stock numeric,
               purchased numeric, released numeric, available numeric, value numeric, last_purchase date, last_release date,
               category text, for_product text, size text, image_url text, last_rate numeric, is_low boolean)
language sql stable security definer set search_path = public as $$
  with bt as (
    select b.id, b.item_id, b.qty, b.rate, pp.purchase_date from india_batches b join india_purchases pp on pp.id = b.purchase_id
    where pp.purchase_date <= p_as_of
  ), used as (
    select a.batch_id, sum(a.qty) as qty
    from india_release_alloc a join india_release_lines rl on rl.id = a.release_line_id join india_releases r on r.id = rl.release_id
    where r.release_date <= p_as_of group by a.batch_id
  ), rel as (
    select rl.item_id, sum(rl.qty) as qty, max(r.release_date) as last_date
    from india_release_lines rl join india_releases r on r.id = rl.release_id
    where r.release_date <= p_as_of group by rl.item_id
  ), agg as (
    select i.id, i.code, i.name, i.unit, i.hsn, i.min_stock, i.category, i.for_product, i.size, i.image_url,
           coalesce(sum(bt.qty), 0) as purchased,
           coalesce(max(rel.qty), 0) as released,
           coalesce(sum(bt.qty - coalesce(u.qty, 0)), 0) as available,
           round(coalesce(sum((bt.qty - coalesce(u.qty, 0)) * bt.rate), 0), 2) as value,
           max(bt.purchase_date) as last_purchase,
           max(rel.last_date) as last_release,
           (select b2.rate from india_batches b2 join india_purchases p2 on p2.id = b2.purchase_id
             where b2.item_id = i.id and p2.purchase_date <= p_as_of order by p2.purchase_date desc, b2.id desc limit 1) as last_rate
    from india_items i
    left join bt on bt.item_id = i.id
    left join used u on u.batch_id = bt.id
    left join rel on rel.item_id = i.id
    where can('india_stock') and (i.is_active or exists (select 1 from india_batches x where x.item_id = i.id))
    group by i.id
  )
  select id, code, name, unit, hsn, min_stock, purchased, released, available, value, last_purchase, last_release,
         category, for_product, size, image_url, last_rate, (min_stock > 0 and available <= min_stock)
  from agg order by category, name
$$;
revoke execute on function india_stock_balance(date) from public, anon;
grant execute on function india_stock_balance(date) to authenticated;

-- ---------- Artwork / photo storage ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('india-items', 'india-items', true, 10485760, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = true, file_size_limit = 10485760,
  allowed_mime_types = array['image/jpeg','image/png','image/webp','application/pdf'];

drop policy if exists "india items: read" on storage.objects;
create policy "india items: read" on storage.objects for select using (bucket_id = 'india-items');
drop policy if exists "india items: upload" on storage.objects;
create policy "india items: upload" on storage.objects for insert to authenticated with check (bucket_id = 'india-items' and public.can('india_stock'));
drop policy if exists "india items: update" on storage.objects;
create policy "india items: update" on storage.objects for update to authenticated using (bucket_id = 'india-items' and public.can('india_stock'));
drop policy if exists "india items: delete" on storage.objects;
create policy "india items: delete" on storage.objects for delete to authenticated using (bucket_id = 'india-items' and public.can('india_stock'));

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  32 - Product purchase / selling price with CGST, SGST, IGST
--   india_items : purchase_price + purchase_cgst/sgst/igst %, sell_price + sell_cgst/sgst/igst %
--   Purchase (inward) lines keep CGST / SGST / IGST rate and amount.
--   Saving an inward updates the product's purchase price & GST % (latest purchase = new master value).
-- Run once in Supabase SQL Editor (after 30 and 31).
-- =====================================================================

alter table india_items
  add column if not exists purchase_price numeric(14,4) not null default 0,
  add column if not exists purchase_cgst  numeric(5,2)  not null default 0,
  add column if not exists purchase_sgst  numeric(5,2)  not null default 0,
  add column if not exists purchase_igst  numeric(5,2)  not null default 0,
  add column if not exists sell_price     numeric(14,4) not null default 0,
  add column if not exists sell_cgst      numeric(5,2)  not null default 0,
  add column if not exists sell_sgst      numeric(5,2)  not null default 0,
  add column if not exists sell_igst      numeric(5,2)  not null default 0;

-- Existing items: the old single GST % becomes CGST + SGST (half each) for purchase.
update india_items set purchase_cgst = gst_rate / 2, purchase_sgst = gst_rate / 2
 where gst_rate > 0 and purchase_cgst = 0 and purchase_sgst = 0 and purchase_igst = 0;
-- Latest purchase rate as the starting purchase price.
update india_items i set purchase_price = x.rate
  from (select distinct on (b.item_id) b.item_id, b.rate
          from india_batches b join india_purchases p on p.id = b.purchase_id
         order by b.item_id, p.purchase_date desc, b.id desc) x
 where x.item_id = i.id and i.purchase_price = 0 and x.rate > 0;

alter table india_batches
  add column if not exists cgst_rate   numeric(5,2)  not null default 0,
  add column if not exists sgst_rate   numeric(5,2)  not null default 0,
  add column if not exists igst_rate   numeric(5,2)  not null default 0,
  add column if not exists cgst_amount numeric(16,2) not null default 0,
  add column if not exists sgst_amount numeric(16,2) not null default 0,
  add column if not exists igst_amount numeric(16,2) not null default 0;
alter table india_purchases
  add column if not exists cgst_amount numeric(16,2) not null default 0,
  add column if not exists sgst_amount numeric(16,2) not null default 0,
  add column if not exists igst_amount numeric(16,2) not null default 0;

/**
 * p: {purchase_date, supplier, bill_no, notes,
 *     lines:[{item_id, qty, rate? | value?, cgst_rate?, sgst_rate?, igst_rate?  (or old gst_rate = CGST+SGST)}]}
 * Price is optional (rate per unit OR total value). The product's purchase price / GST % are updated to this entry.
 */
create or replace function india_save_purchase(p jsonb) returns india_purchases
language plpgsql security definer set search_path = public as $$
declare
  v india_purchases%rowtype; l jsonb; i int := 0; v_qty numeric; v_rate numeric; v_val numeric;
  v_c numeric; v_s numeric; v_g numeric; v_ca numeric; v_sa numeric; v_ga numeric; v_item bigint; v_split boolean;
begin
  perform assert_can('india_stock');
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one item'; end if;
  insert into india_purchases (doc_no, purchase_date, supplier, bill_no, notes)
  values (next_doc_no('IND_PUR'), coalesce((p->>'purchase_date')::date, current_date), nullif(trim(p->>'supplier'), ''),
          nullif(trim(p->>'bill_no'), ''), nullif(trim(p->>'notes'), ''))
  returning * into v;
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_qty := coalesce((l->>'qty')::numeric, 0);
    continue when v_qty <= 0;
    v_item := (l->>'item_id')::bigint;
    if not exists (select 1 from india_items where id = v_item) then raise exception 'Select the item on every line'; end if;
    i := i + 1;
    if nullif(l->>'rate', '') is null and nullif(l->>'value', '') is not null then
      v_val := round((l->>'value')::numeric, 2);
      v_rate := round(v_val / v_qty, 4);
    else
      v_rate := round(coalesce(nullif(l->>'rate', '')::numeric, 0), 4);
      v_val := round(v_qty * v_rate, 2);
    end if;
    v_split := l ? 'cgst_rate' or l ? 'sgst_rate' or l ? 'igst_rate';
    if v_split then
      v_c := coalesce(nullif(l->>'cgst_rate', '')::numeric, 0);
      v_s := coalesce(nullif(l->>'sgst_rate', '')::numeric, 0);
      v_g := coalesce(nullif(l->>'igst_rate', '')::numeric, 0);
    else
      v_c := coalesce(nullif(l->>'gst_rate', '')::numeric, 0) / 2; v_s := v_c; v_g := 0;
    end if;
    v_ca := round(v_val * v_c / 100, 2); v_sa := round(v_val * v_s / 100, 2); v_ga := round(v_val * v_g / 100, 2);
    insert into india_batches (purchase_id, line_no, item_id, qty, rate, value, gst_rate, gst_amount, total, remaining_qty,
                               cgst_rate, sgst_rate, igst_rate, cgst_amount, sgst_amount, igst_amount)
    values (v.id, i, v_item, v_qty, v_rate, v_val, v_c + v_s + v_g, v_ca + v_sa + v_ga, v_val + v_ca + v_sa + v_ga, v_qty,
            v_c, v_s, v_g, v_ca, v_sa, v_ga);
    -- Latest purchase becomes the product's purchase price (only when a price was given);
    -- GST % too when this entry gave CGST / SGST / IGST (the sticker / cover register does not).
    if v_rate > 0 and v_split then
      update india_items set purchase_price = v_rate, purchase_cgst = v_c, purchase_sgst = v_s, purchase_igst = v_g,
                             gst_rate = v_c + v_s + v_g
       where id = v_item;
    elsif v_rate > 0 then
      update india_items set purchase_price = v_rate where id = v_item;
    end if;
  end loop;
  if i = 0 then raise exception 'Enter a quantity for at least one item'; end if;
  update india_purchases set
    value       = (select coalesce(sum(value), 0) from india_batches where purchase_id = v.id),
    cgst_amount = (select coalesce(sum(cgst_amount), 0) from india_batches where purchase_id = v.id),
    sgst_amount = (select coalesce(sum(sgst_amount), 0) from india_batches where purchase_id = v.id),
    igst_amount = (select coalesce(sum(igst_amount), 0) from india_batches where purchase_id = v.id),
    gst_amount  = (select coalesce(sum(gst_amount), 0) from india_batches where purchase_id = v.id),
    total       = (select coalesce(sum(total), 0) from india_batches where purchase_id = v.id)
  where id = v.id returning * into v;
  return v;
end $$;

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  33 - India Accounts (GST, Tamil Nadu) + Finance / Operations roles
--   Roles   : FINANCE (accounts & GST), OPERATIONS (product / sticker & cover inventory). EXPORTER keeps export documents.
--   Areas   : india_accounts, india_stock (product inventory), india_packing (stickers & covers), gst_lock
--   Masters : india_suppliers / india_customers (GSTIN, state), gst_settings (GSTIN, LUT, bank)
--   Sales   : india_sales (domestic GST tax invoice, B2B / B2C) -> releases stock FIFO
--   Exports : shipping bill no / date / port code / export type on export_invoices (GSTR-1 table 6A, refund)
--   Money   : bank / cash accounts, payments & receipts (FIRC / e-BRC), expenses with GST (ITC)
--   Returns : GSTR-2B upload store, monthly period lock after filing
-- Run once in Supabase SQL Editor (after 30-32).
-- =====================================================================

-- ---------------------------------------------------------------- roles & permissions
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check
  check (role in ('ADMIN','ACCOUNTS','MANAGER','CASHIER','SALESMAN','STOREKEEPER','EXPORTER','FINANCE','OPERATIONS'));

insert into role_permissions (area, role) values
  ('web_portal', 'FINANCE'), ('web_portal', 'OPERATIONS'),
  ('india_accounts', 'ADMIN'), ('india_accounts', 'FINANCE'),
  ('gst_lock', 'ADMIN'), ('gst_lock', 'FINANCE'),
  ('india_stock', 'OPERATIONS'),
  ('india_packing', 'ADMIN'), ('india_packing', 'MANAGER'), ('india_packing', 'OPERATIONS')
on conflict do nothing;
-- Product / sticker & cover inventory: Operations team (admin can tick other roles in Security -> Roles).
delete from role_permissions where role = 'EXPORTER' and area = 'india_stock';

-- Exporter / Finance / Operations are not "active users" of the Singapore shop system.
create or replace function is_active_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and is_active and role not in ('EXPORTER','FINANCE','OPERATIONS'))
$$;
do $$
declare t text;
begin
  foreach t in array array['products','categories','uoms','brands','locations','settings','role_permissions'] loop
    execute format('drop policy if exists "exporter_read" on %I', t);
    execute format('create policy "exporter_read" on %I for select to authenticated using (app_role() in (''EXPORTER'',''FINANCE'',''OPERATIONS''))', t);
  end loop;
end $$;

create or replace function india_can_read() returns boolean
language sql stable security definer set search_path = public as $$
  select can('india_stock') or can('india_packing') or can('india_accounts')
$$;
/** Inventory permission for one item: stickers & covers need india_packing, products need india_stock. */
create or replace function india_assert_item(p_item bigint) returns void
language plpgsql stable security definer set search_path = public as $$
declare c text;
begin
  select category into c from india_items where id = p_item;
  if c is null then raise exception 'Select the item on every line'; end if;
  if c in ('STICKER','COVER') then
    if not can('india_packing') then raise exception 'You do not have permission for sticker & cover stock' using errcode = '42501'; end if;
  elsif not can('india_stock') then
    raise exception 'You do not have permission for product stock' using errcode = '42501';
  end if;
end $$;

-- Read access: inventory teams + finance (registers); products also for export documents.
do $$
declare t text;
begin
  foreach t in array array['india_purchases','india_batches','india_releases','india_release_lines','india_release_alloc'] loop
    execute format('drop policy if exists "india_read" on %I', t);
    execute format('create policy "india_read" on %I for select to authenticated using (india_can_read())', t);
  end loop;
end $$;
drop policy if exists "india_read" on india_items;
create policy "india_read" on india_items for select to authenticated using (india_can_read() or can('export_invoice'));
drop policy if exists "india_items_insert" on india_items;
drop policy if exists "india_items_update" on india_items;
create policy "india_items_insert" on india_items for insert to authenticated
  with check (case when category in ('STICKER','COVER') then can('india_packing') else can('india_stock') end);
create policy "india_items_update" on india_items for update to authenticated
  using (can('india_stock') or can('india_packing') or can('export_invoice') or can('india_accounts'))
  with check (case when category in ('STICKER','COVER') then can('india_packing') else can('india_stock') or can('export_invoice') or can('india_accounts') end);

drop policy if exists "india items: upload" on storage.objects;
create policy "india items: upload" on storage.objects for insert to authenticated with check (bucket_id = 'india-items' and (public.can('india_stock') or public.can('india_packing')));
drop policy if exists "india items: update" on storage.objects;
create policy "india items: update" on storage.objects for update to authenticated using (bucket_id = 'india-items' and (public.can('india_stock') or public.can('india_packing')));
drop policy if exists "india items: delete" on storage.objects;
create policy "india items: delete" on storage.objects for delete to authenticated using (bucket_id = 'india-items' and (public.can('india_stock') or public.can('india_packing')));

drop policy if exists "export_invoice_read" on export_invoices;
create policy "export_invoice_read" on export_invoices for select to authenticated using (can('export_invoice') or can('india_accounts'));

-- ---------------------------------------------------------------- settings, parties, periods
create table if not exists gst_settings (
  id           int primary key default 1 check (id = 1),
  legal_name   text, trade_name text, gstin text, state text not null default '33-Tamil Nadu',
  address      text, phone text, email text,
  lut_arn      text, lut_from date, lut_to date,
  filing       text not null default 'MONTHLY' check (filing in ('MONTHLY','QRMP')),
  einvoice     boolean not null default false,
  bank_name    text, bank_account text, bank_ifsc text, bank_branch text,
  sale_prefix  text not null default 'TI',
  updated_at   timestamptz not null default now()
);
insert into gst_settings (id, legal_name, trade_name, gstin)
select 1, coalesce((select exporter_name from export_invoices order by id desc limit 1), 'STAR LUCENTS'),
          coalesce((select exporter_name from export_invoices order by id desc limit 1), 'STAR LUCENTS'),
          (select gst_no from export_invoices where gst_no is not null order by id desc limit 1)
on conflict (id) do nothing;

create table if not exists india_suppliers (
  id bigint generated always as identity primary key,
  code text not null unique, name text not null, gstin text, state text not null default '33-Tamil Nadu',
  address text, phone text, email text, is_active boolean not null default true, created_at timestamptz not null default now()
);
create table if not exists india_customers (
  id bigint generated always as identity primary key,
  code text not null unique, name text not null, gstin text, state text not null default '33-Tamil Nadu',
  address text, phone text, email text, is_active boolean not null default true, created_at timestamptz not null default now()
);
create table if not exists gst_periods (
  period      text primary key,              -- YYYY-MM
  gstr1_filed date, gstr3b_filed date, gstr1_arn text, gstr3b_arn text,
  locked      boolean not null default false,
  notes       text,
  locked_by   uuid references profiles(id), locked_at timestamptz
);
create or replace function gst_period_locked(d date) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select locked from gst_periods where period = to_char(d, 'YYYY-MM')), false)
$$;
create or replace function gst_assert_open(d date) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if d is not null and gst_period_locked(d) then
    raise exception 'GST period % is locked (return filed). Ask Finance to unlock it first.', to_char(d, 'MM/YYYY');
  end if;
end $$;

-- ---------------------------------------------------------------- inward (purchase) with supplier GSTIN
alter table india_purchases add column if not exists supplier_id bigint references india_suppliers(id);
alter table india_purchases add column if not exists bill_date date;
alter table india_purchases add column if not exists itc_eligible boolean not null default true;

/**
 * p: {purchase_date, bill_date?, supplier_id?, supplier, bill_no, notes, itc_eligible?,
 *     lines:[{item_id, qty, rate? | value?, cgst_rate?, sgst_rate?, igst_rate?  (or old gst_rate)}]}
 */
create or replace function india_save_purchase(p jsonb) returns india_purchases
language plpgsql security definer set search_path = public as $$
declare
  v india_purchases%rowtype; l jsonb; i int := 0; v_qty numeric; v_rate numeric; v_val numeric;
  v_c numeric; v_s numeric; v_g numeric; v_ca numeric; v_sa numeric; v_ga numeric; v_item bigint; v_split boolean;
  v_sup india_suppliers%rowtype; v_bill date;
begin
  if not (can('india_stock') or can('india_packing')) then raise exception 'You do not have permission for inward' using errcode = '42501'; end if;
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one item'; end if;
  v_bill := coalesce(nullif(p->>'bill_date','')::date, nullif(p->>'purchase_date','')::date, current_date);
  perform gst_assert_open(v_bill);
  if nullif(p->>'supplier_id','') is not null then select * into v_sup from india_suppliers where id = (p->>'supplier_id')::bigint; end if;
  insert into india_purchases (doc_no, purchase_date, bill_date, supplier_id, supplier, bill_no, notes, itc_eligible)
  values (next_doc_no('IND_PUR'), coalesce(nullif(p->>'purchase_date','')::date, current_date), v_bill, v_sup.id,
          coalesce(v_sup.name, nullif(trim(p->>'supplier'), '')), nullif(trim(p->>'bill_no'), ''), nullif(trim(p->>'notes'), ''),
          coalesce((p->>'itc_eligible')::boolean, true))
  returning * into v;
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_qty := coalesce((l->>'qty')::numeric, 0);
    continue when v_qty <= 0;
    v_item := (l->>'item_id')::bigint;
    perform india_assert_item(v_item);
    i := i + 1;
    if nullif(l->>'rate', '') is null and nullif(l->>'value', '') is not null then
      v_val := round((l->>'value')::numeric, 2);
      v_rate := round(v_val / v_qty, 4);
    else
      v_rate := round(coalesce(nullif(l->>'rate', '')::numeric, 0), 4);
      v_val := round(v_qty * v_rate, 2);
    end if;
    v_split := l ? 'cgst_rate' or l ? 'sgst_rate' or l ? 'igst_rate';
    if v_split then
      v_c := coalesce(nullif(l->>'cgst_rate', '')::numeric, 0);
      v_s := coalesce(nullif(l->>'sgst_rate', '')::numeric, 0);
      v_g := coalesce(nullif(l->>'igst_rate', '')::numeric, 0);
    else
      v_c := coalesce(nullif(l->>'gst_rate', '')::numeric, 0) / 2; v_s := v_c; v_g := 0;
    end if;
    v_ca := round(v_val * v_c / 100, 2); v_sa := round(v_val * v_s / 100, 2); v_ga := round(v_val * v_g / 100, 2);
    insert into india_batches (purchase_id, line_no, item_id, qty, rate, value, gst_rate, gst_amount, total, remaining_qty,
                               cgst_rate, sgst_rate, igst_rate, cgst_amount, sgst_amount, igst_amount)
    values (v.id, i, v_item, v_qty, v_rate, v_val, v_c + v_s + v_g, v_ca + v_sa + v_ga, v_val + v_ca + v_sa + v_ga, v_qty,
            v_c, v_s, v_g, v_ca, v_sa, v_ga);
    if v_rate > 0 and v_split then
      update india_items set purchase_price = v_rate, purchase_cgst = v_c, purchase_sgst = v_s, purchase_igst = v_g, gst_rate = v_c + v_s + v_g where id = v_item;
    elsif v_rate > 0 then
      update india_items set purchase_price = v_rate where id = v_item;
    end if;
  end loop;
  if i = 0 then raise exception 'Enter a quantity for at least one item'; end if;
  update india_purchases set
    value       = (select coalesce(sum(value), 0) from india_batches where purchase_id = v.id),
    cgst_amount = (select coalesce(sum(cgst_amount), 0) from india_batches where purchase_id = v.id),
    sgst_amount = (select coalesce(sum(sgst_amount), 0) from india_batches where purchase_id = v.id),
    igst_amount = (select coalesce(sum(igst_amount), 0) from india_batches where purchase_id = v.id),
    gst_amount  = (select coalesce(sum(gst_amount), 0) from india_batches where purchase_id = v.id),
    total       = (select coalesce(sum(total), 0) from india_batches where purchase_id = v.id)
  where id = v.id returning * into v;
  return v;
end $$;

create or replace function india_delete_purchase(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v india_purchases%rowtype; b record;
begin
  select * into v from india_purchases where id = p_id;
  if not found then return; end if;
  perform gst_assert_open(coalesce(v.bill_date, v.purchase_date));
  for b in select item_id from india_batches where purchase_id = p_id loop perform india_assert_item(b.item_id); end loop;
  if exists (select 1 from india_batches bb join india_release_alloc a on a.batch_id = bb.id where bb.purchase_id = p_id) then
    raise exception 'Stock from this purchase has already been released. Delete those releases first.';
  end if;
  delete from india_purchases where id = p_id;
end $$;

-- ---------------------------------------------------------------- outward (FIFO) — internal + permission wrappers
create or replace function india_release_internal(p jsonb) returns india_releases
language plpgsql security definer set search_path = public as $$
declare
  v india_releases%rowtype; l jsonb; i int := 0; v_line bigint; v_need numeric; v_take numeric; v_avail numeric; v_val numeric;
  b record; it india_items%rowtype; v_date date := coalesce(nullif(p->>'release_date','')::date, current_date);
begin
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one item'; end if;
  insert into india_releases (doc_no, release_date, notes) values (next_doc_no('IND_REL'), v_date, nullif(trim(p->>'notes'), '')) returning * into v;
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_need := coalesce((l->>'qty')::numeric, 0);
    continue when v_need <= 0;
    select * into it from india_items where id = (l->>'item_id')::bigint;
    if not found then raise exception 'Select the item on every line'; end if;
    select coalesce(sum(remaining_qty), 0) into v_avail
      from india_batches bb join india_purchases pp on pp.id = bb.purchase_id where bb.item_id = it.id and pp.purchase_date <= v_date;
    if v_avail + 0.0005 < v_need then
      raise exception '% — only % % available on % (asked %)', it.name, rtrim(rtrim(round(v_avail, 3)::text, '0'), '.'), it.unit,
        to_char(v_date, 'DD/MM/YYYY'), rtrim(rtrim(round(v_need, 3)::text, '0'), '.');
    end if;
    i := i + 1;
    insert into india_release_lines (release_id, line_no, item_id, qty, remarks) values (v.id, i, it.id, v_need, nullif(trim(l->>'remarks'), '')) returning id into v_line;
    v_val := 0;
    for b in
      select bb.id, bb.remaining_qty, bb.rate from india_batches bb join india_purchases pp on pp.id = bb.purchase_id
       where bb.item_id = it.id and bb.remaining_qty > 0 and pp.purchase_date <= v_date
       order by pp.purchase_date, bb.id for update of bb
    loop
      exit when v_need <= 0;
      v_take := least(v_need, b.remaining_qty);
      update india_batches set remaining_qty = remaining_qty - v_take where id = b.id;
      insert into india_release_alloc (release_line_id, batch_id, qty, rate) values (v_line, b.id, v_take, b.rate);
      v_val := v_val + v_take * b.rate;
      v_need := v_need - v_take;
    end loop;
    update india_release_lines set value = round(v_val, 2) where id = v_line;
  end loop;
  if i = 0 then raise exception 'Enter a quantity for at least one item'; end if;
  update india_releases set value = (select coalesce(sum(value), 0) from india_release_lines where release_id = v.id) where id = v.id returning * into v;
  return v;
end $$;
create or replace function india_unrelease_internal(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  for a in select al.batch_id, al.qty from india_release_alloc al join india_release_lines rl on rl.id = al.release_line_id where rl.release_id = p_id loop
    update india_batches set remaining_qty = remaining_qty + a.qty where id = a.batch_id;
  end loop;
  delete from india_releases where id = p_id;
end $$;
revoke execute on function india_release_internal(jsonb) from public, anon, authenticated;
revoke execute on function india_unrelease_internal(bigint) from public, anon, authenticated;

create or replace function india_save_release(p jsonb) returns india_releases
language plpgsql security definer set search_path = public as $$
declare l jsonb;
begin
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    if coalesce((l->>'qty')::numeric, 0) > 0 then perform india_assert_item((l->>'item_id')::bigint); end if;
  end loop;
  return india_release_internal(p);
end $$;
create or replace function india_delete_release(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if exists (select 1 from india_sales where release_id = p_id) then raise exception 'This stock was released by a sales invoice — cancel the invoice instead.'; end if;
  for r in select item_id from india_release_lines where release_id = p_id loop perform india_assert_item(r.item_id); end loop;
  perform india_unrelease_internal(p_id);
end $$;

-- Balance / ledger readable by inventory teams and finance
create or replace function india_stock_balance(p_as_of date default current_date)
returns table (item_id bigint, code text, name text, unit text, hsn text, min_stock numeric,
               purchased numeric, released numeric, available numeric, value numeric, last_purchase date, last_release date,
               category text, for_product text, size text, image_url text, last_rate numeric, is_low boolean)
language sql stable security definer set search_path = public as $$
  with bt as (
    select b.id, b.item_id, b.qty, b.rate, pp.purchase_date from india_batches b join india_purchases pp on pp.id = b.purchase_id
    where pp.purchase_date <= p_as_of
  ), used as (
    select a.batch_id, sum(a.qty) as qty
    from india_release_alloc a join india_release_lines rl on rl.id = a.release_line_id join india_releases r on r.id = rl.release_id
    where r.release_date <= p_as_of group by a.batch_id
  ), rel as (
    select rl.item_id, sum(rl.qty) as qty, max(r.release_date) as last_date
    from india_release_lines rl join india_releases r on r.id = rl.release_id where r.release_date <= p_as_of group by rl.item_id
  ), agg as (
    select i.id, i.code, i.name, i.unit, i.hsn, i.min_stock, i.category, i.for_product, i.size, i.image_url,
           coalesce(sum(bt.qty), 0) as purchased, coalesce(max(rel.qty), 0) as released,
           coalesce(sum(bt.qty - coalesce(u.qty, 0)), 0) as available,
           round(coalesce(sum((bt.qty - coalesce(u.qty, 0)) * bt.rate), 0), 2) as value,
           max(bt.purchase_date) as last_purchase, max(rel.last_date) as last_release,
           (select b2.rate from india_batches b2 join india_purchases p2 on p2.id = b2.purchase_id
             where b2.item_id = i.id and p2.purchase_date <= p_as_of order by p2.purchase_date desc, b2.id desc limit 1) as last_rate
    from india_items i
    left join bt on bt.item_id = i.id left join used u on u.batch_id = bt.id left join rel on rel.item_id = i.id
    where india_can_read() and (i.is_active or exists (select 1 from india_batches x where x.item_id = i.id))
    group by i.id
  )
  select id, code, name, unit, hsn, min_stock, purchased, released, available, value, last_purchase, last_release,
         category, for_product, size, image_url, last_rate, (min_stock > 0 and available <= min_stock)
  from agg order by category, name
$$;
create or replace function india_stock_ledger(p_item bigint, p_from date, p_to date)
returns table (seq bigint, tx_date date, doc_no text, kind text, party text, qty_in numeric, qty_out numeric, rate numeric, value numeric, balance numeric)
language sql stable security definer set search_path = public as $$
  with mv as (
    select pp.purchase_date as d, pp.doc_no, 'IN'::text as kind, concat_ws(' · ', pp.supplier, 'Bill ' || pp.bill_no) as party,
           b.qty as qin, 0::numeric as qout, b.rate, b.value, pp.created_at as ts
    from india_batches b join india_purchases pp on pp.id = b.purchase_id where b.item_id = p_item
    union all
    select r.release_date, r.doc_no, 'OUT', coalesce(rl.remarks, r.notes), 0, rl.qty,
           case when rl.qty > 0 then round(rl.value / rl.qty, 4) end, rl.value, r.created_at
    from india_release_lines rl join india_releases r on r.id = rl.release_id where rl.item_id = p_item
  ), opening as (select coalesce(sum(qin - qout), 0) as bal from mv where d < p_from)
  select * from (
    select 0::bigint, null::date, 'OPENING', 'OPENING', null, null::numeric, null::numeric, null::numeric, null::numeric, (select bal from opening)
    where india_can_read()
    union all
    select row_number() over (order by d, ts, doc_no), d, doc_no, kind, party, qin, qout, rate, value,
           (select bal from opening) + sum(qin - qout) over (order by d, ts, doc_no)
    from mv where d between p_from and p_to and india_can_read()
  ) x order by 1
$$;

-- ---------------------------------------------------------------- exports: shipping bill (GSTR-1 6A, refund)
alter table export_invoices
  add column if not exists export_type        text not null default 'WOPAY' check (export_type in ('WOPAY','WPAY')),
  add column if not exists shipping_bill_no   text,
  add column if not exists shipping_bill_date date,
  add column if not exists port_code          text,
  add column if not exists fob_inr            numeric(16,2),
  add column if not exists igst_rate          numeric(5,2) not null default 0;

-- Filed periods cannot be changed (e-way bill / vehicle updates still allowed).
create or replace function trg_export_invoice_lock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then perform gst_assert_open(old.invoice_date); return old; end if;
  if (new.lines, new.total_amount, new.invoice_no, new.invoice_date, new.currency, new.exchange_rate, new.shipping_bill_no, new.export_type)
     is distinct from (old.lines, old.total_amount, old.invoice_no, old.invoice_date, old.currency, old.exchange_rate, old.shipping_bill_no, old.export_type) then
    perform gst_assert_open(old.invoice_date);
    perform gst_assert_open(new.invoice_date);
  end if;
  return new;
end $$;
drop trigger if exists export_invoice_lock on export_invoices;
create trigger export_invoice_lock before update or delete on export_invoices for each row execute function trg_export_invoice_lock();
revoke execute on function trg_export_invoice_lock() from public, anon, authenticated;

-- ---------------------------------------------------------------- domestic sales (GST tax invoice)
insert into doc_sequences (key, prefix) values ('IND_SAL', 'TI'), ('IND_PAY', 'PV'), ('IND_EXP', 'EX') on conflict (key) do nothing;

create table if not exists india_sales (
  id              bigint generated always as identity primary key,
  doc_no          text not null unique,
  invoice_date    date not null default current_date,
  customer_id     bigint references india_customers(id),
  customer_name   text not null,
  gstin           text,                       -- empty = unregistered (B2C)
  place_of_supply text not null,              -- e.g. 33-Tamil Nadu
  reverse_charge  boolean not null default false,
  notes           text,
  taxable         numeric(16,2) not null default 0,
  cgst            numeric(16,2) not null default 0,
  sgst            numeric(16,2) not null default 0,
  igst            numeric(16,2) not null default 0,
  round_off       numeric(8,2)  not null default 0,
  total           numeric(16,2) not null default 0,
  status          text not null default 'ACTIVE' check (status in ('ACTIVE','CANCELLED')),
  release_id      bigint references india_releases(id) on delete set null,
  created_by      uuid references profiles(id) default auth.uid(),
  created_at      timestamptz not null default now()
);
create table if not exists india_sale_lines (
  id          bigint generated always as identity primary key,
  sale_id     bigint not null references india_sales(id) on delete cascade,
  line_no     int not null default 0,
  item_id     bigint references india_items(id),
  description text not null,
  hsn         text,
  unit        text,
  qty         numeric(14,3) not null check (qty > 0),
  rate        numeric(14,4) not null default 0,
  taxable     numeric(16,2) not null default 0,
  cgst_rate   numeric(5,2) not null default 0, sgst_rate numeric(5,2) not null default 0, igst_rate numeric(5,2) not null default 0,
  cgst        numeric(16,2) not null default 0, sgst numeric(16,2) not null default 0, igst numeric(16,2) not null default 0,
  total       numeric(16,2) not null default 0
);

/**
 * p: {invoice_date, customer_id? | customer_name, gstin?, place_of_supply?, reverse_charge?, notes, release_stock (default true),
 *     lines:[{item_id?, description?, hsn?, unit?, qty, rate, gst_rate? | cgst_rate/sgst_rate/igst_rate}]}
 * Intra-state (place of supply = our state) -> CGST + SGST (half each), else IGST.  Stock released FIFO for item lines.
 */
create or replace function india_save_sale(p jsonb) returns india_sales
language plpgsql security definer set search_path = public as $$
declare
  v india_sales%rowtype; c india_customers%rowtype; l jsonb; i int := 0; it india_items%rowtype;
  v_date date := coalesce(nullif(p->>'invoice_date','')::date, current_date);
  v_home text := left(coalesce((select state from gst_settings where id = 1), '33'), 2);
  v_pos text; v_intra boolean; v_qty numeric; v_rate numeric; v_tx numeric; v_gr numeric; v_c numeric; v_s numeric; v_g numeric;
  v_rel jsonb := '[]'::jsonb; v_r india_releases%rowtype; v_sum numeric;
begin
  if not (can('india_accounts') or can('india_stock')) then raise exception 'You do not have permission for sales invoices' using errcode = '42501'; end if;
  perform gst_assert_open(v_date);
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one item'; end if;
  if nullif(p->>'customer_id','') is not null then select * into c from india_customers where id = (p->>'customer_id')::bigint; end if;
  if coalesce(c.name, nullif(trim(p->>'customer_name'),'')) is null then raise exception 'Select or enter the customer'; end if;
  v_pos := coalesce(nullif(p->>'place_of_supply',''), c.state, (select state from gst_settings where id = 1), '33-Tamil Nadu');
  v_intra := left(v_pos, 2) = v_home;
  insert into india_sales (doc_no, invoice_date, customer_id, customer_name, gstin, place_of_supply, reverse_charge, notes)
  values (next_doc_no('IND_SAL'), v_date, c.id, coalesce(c.name, trim(p->>'customer_name')),
          nullif(upper(trim(coalesce(c.gstin, p->>'gstin'))), ''), v_pos, coalesce((p->>'reverse_charge')::boolean, false), nullif(trim(p->>'notes'),''))
  returning * into v;
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_qty := coalesce((l->>'qty')::numeric, 0);
    continue when v_qty <= 0;
    it := null;
    if nullif(l->>'item_id','') is not null then select * into it from india_items where id = (l->>'item_id')::bigint; end if;
    i := i + 1;
    v_rate := round(coalesce(nullif(l->>'rate','')::numeric, it.sell_price, 0), 4);
    v_tx := round(v_qty * v_rate, 2);
    v_gr := coalesce(nullif(l->>'gst_rate','')::numeric,
                     nullif(coalesce((l->>'cgst_rate')::numeric,0) + coalesce((l->>'sgst_rate')::numeric,0) + coalesce((l->>'igst_rate')::numeric,0), 0),
                     case when v_intra then it.sell_cgst + it.sell_sgst else it.sell_igst end,
                     it.sell_igst, 0);
    if v_intra then v_c := round(v_tx * v_gr / 200, 2); v_s := v_c; v_g := 0;
    else v_c := 0; v_s := 0; v_g := round(v_tx * v_gr / 100, 2); end if;
    insert into india_sale_lines (sale_id, line_no, item_id, description, hsn, unit, qty, rate, taxable, cgst_rate, sgst_rate, igst_rate, cgst, sgst, igst, total)
    values (v.id, i, it.id, coalesce(nullif(trim(l->>'description'),''), it.name, 'Item'), coalesce(nullif(l->>'hsn',''), it.hsn),
            coalesce(nullif(l->>'unit',''), it.unit, 'NOS'), v_qty, v_rate, v_tx,
            case when v_intra then v_gr / 2 else 0 end, case when v_intra then v_gr / 2 else 0 end, case when v_intra then 0 else v_gr end,
            v_c, v_s, v_g, v_tx + v_c + v_s + v_g);
    if it.id is not null then
      if v_rate > 0 then update india_items set sell_price = v_rate where id = it.id; end if;
      if coalesce((p->>'release_stock')::boolean, true) and it.category = 'GOODS' then
        v_rel := v_rel || jsonb_build_object('item_id', it.id, 'qty', v_qty, 'remarks', 'Sale ' || v.doc_no);
      end if;
    end if;
  end loop;
  if i = 0 then raise exception 'Enter a quantity for at least one item'; end if;
  select sum(taxable), sum(cgst), sum(sgst), sum(igst), sum(total) into v.taxable, v.cgst, v.sgst, v.igst, v_sum from india_sale_lines where sale_id = v.id;
  update india_sales set taxable = v.taxable, cgst = v.cgst, sgst = v.sgst, igst = v.igst,
         round_off = round(v_sum) - v_sum, total = round(v_sum)
   where id = v.id returning * into v;
  if jsonb_array_length(v_rel) > 0 then
    v_r := india_release_internal(jsonb_build_object('release_date', v_date, 'notes', 'Sales invoice ' || v.doc_no || ' · ' || v.customer_name, 'lines', v_rel));
    update india_sales set release_id = v_r.id where id = v.id returning * into v;
  end if;
  return v;
end $$;

create or replace function india_cancel_sale(p_id bigint) returns india_sales
language plpgsql security definer set search_path = public as $$
declare v india_sales%rowtype;
begin
  if not (can('india_accounts') or can('india_stock')) then raise exception 'You do not have permission' using errcode = '42501'; end if;
  select * into v from india_sales where id = p_id for update;
  if not found then raise exception 'Invoice not found'; end if;
  perform gst_assert_open(v.invoice_date);
  if v.status = 'CANCELLED' then return v; end if;
  if v.release_id is not null then perform india_unrelease_internal(v.release_id); end if;
  update india_sales set status = 'CANCELLED', release_id = null where id = p_id returning * into v;
  return v;
end $$;

-- ---------------------------------------------------------------- money: accounts, payments / receipts, expenses
create table if not exists india_bank_accounts (
  id bigint generated always as identity primary key,
  name text not null unique, kind text not null default 'BANK' check (kind in ('BANK','CASH')),
  account_no text, ifsc text, opening_balance numeric(16,2) not null default 0, opening_date date,
  is_active boolean not null default true
);
insert into india_bank_accounts (name, kind) values ('Cash', 'CASH') on conflict (name) do nothing;

create table if not exists india_payments (
  id                bigint generated always as identity primary key,
  doc_no            text not null unique default '',
  pay_date          date not null default current_date,
  direction         text not null check (direction in ('IN','OUT')),     -- IN = received, OUT = paid
  party_type        text not null check (party_type in ('SUPPLIER','CUSTOMER','EXPORT','OTHER')),
  supplier_id       bigint references india_suppliers(id),
  customer_id       bigint references india_customers(id),
  export_invoice_id bigint references export_invoices(id) on delete set null,
  sale_id           bigint references india_sales(id) on delete set null,
  party_name        text,
  account_id        bigint references india_bank_accounts(id),
  amount            numeric(16,2) not null check (amount > 0),           -- INR
  currency          text, foreign_amount numeric(16,2),                   -- export realisation
  mode              text, reference text,
  brc_no            text, brc_date date,                                  -- e-BRC / FIRC
  notes             text,
  created_by        uuid references profiles(id) default auth.uid(),
  created_at        timestamptz not null default now()
);
create table if not exists india_expenses (
  id           bigint generated always as identity primary key,
  doc_no       text not null unique default '',
  exp_date     date not null default current_date,
  head         text not null,                                    -- Freight, Rent, Salary, Electricity, Packing ...
  supplier_id  bigint references india_suppliers(id),
  party_name   text, bill_no text,
  taxable      numeric(16,2) not null default 0,
  cgst_rate numeric(5,2) not null default 0, sgst_rate numeric(5,2) not null default 0, igst_rate numeric(5,2) not null default 0,
  cgst numeric(16,2) not null default 0, sgst numeric(16,2) not null default 0, igst numeric(16,2) not null default 0,
  total        numeric(16,2) not null default 0,
  itc_eligible boolean not null default true,
  account_id   bigint references india_bank_accounts(id),         -- paid from (empty = not paid yet)
  notes        text,
  created_by   uuid references profiles(id) default auth.uid(),
  created_at   timestamptz not null default now()
);
create table if not exists gst_2b (
  period      text primary key,     -- YYYY-MM
  data        jsonb not null,
  file_name   text,
  uploaded_by uuid references profiles(id) default auth.uid(),
  uploaded_at timestamptz not null default now()
);

-- numbers + period lock for payments / expenses
create or replace function trg_india_payment() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  if tg_op in ('UPDATE','DELETE') then perform gst_assert_open(old.pay_date); end if;
  if tg_op = 'DELETE' then return old; end if;
  perform gst_assert_open(new.pay_date);
  if tg_op = 'INSERT' and coalesce(new.doc_no, '') = '' then new.doc_no := next_doc_no('IND_PAY'); end if;
  return new;
end $fn$;
create or replace function trg_india_expense() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  if tg_op in ('UPDATE','DELETE') then perform gst_assert_open(old.exp_date); end if;
  if tg_op = 'DELETE' then return old; end if;
  perform gst_assert_open(new.exp_date);
  if tg_op = 'INSERT' and coalesce(new.doc_no, '') = '' then new.doc_no := next_doc_no('IND_EXP'); end if;
  new.cgst := round(new.taxable * new.cgst_rate / 100, 2);
  new.sgst := round(new.taxable * new.sgst_rate / 100, 2);
  new.igst := round(new.taxable * new.igst_rate / 100, 2);
  new.total := new.taxable + new.cgst + new.sgst + new.igst;
  return new;
end $fn$;
drop trigger if exists india_payments_money on india_payments;
create trigger india_payments_money before insert or update or delete on india_payments for each row execute function trg_india_payment();
drop trigger if exists india_expenses_money on india_expenses;
create trigger india_expenses_money before insert or update or delete on india_expenses for each row execute function trg_india_expense();
revoke execute on function trg_india_payment() from public, anon, authenticated;
revoke execute on function trg_india_expense() from public, anon, authenticated;

-- ---------------------------------------------------------------- security for the new tables
do $$
declare t text;
begin
  foreach t in array array['india_suppliers','india_customers','gst_settings','gst_periods','india_sales','india_sale_lines',
                           'india_bank_accounts','india_payments','india_expenses','gst_2b'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "acc_read" on %I', t);
    execute format('drop policy if exists "acc_write" on %I', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
end $$;
-- suppliers: inventory teams pick them on inward; finance maintains them
create policy "acc_read" on india_suppliers for select to authenticated using (india_can_read());
create policy "acc_write" on india_suppliers for all to authenticated using (can('india_accounts') or can('india_stock') or can('india_packing')) with check (can('india_accounts') or can('india_stock') or can('india_packing'));
create policy "acc_read" on india_customers for select to authenticated using (can('india_accounts') or can('india_stock'));
create policy "acc_write" on india_customers for all to authenticated using (can('india_accounts') or can('india_stock')) with check (can('india_accounts') or can('india_stock'));
create policy "acc_read" on gst_settings for select to authenticated using (india_can_read() or can('export_invoice'));
create policy "acc_write" on gst_settings for update to authenticated using (can('india_accounts') or can('settings')) with check (can('india_accounts') or can('settings'));
create policy "acc_read" on gst_periods for select to authenticated using (india_can_read() or can('export_invoice'));
create policy "acc_write" on gst_periods for all to authenticated using (can('gst_lock')) with check (can('gst_lock'));
create policy "acc_read" on india_sales for select to authenticated using (can('india_accounts') or can('india_stock'));
create policy "acc_read" on india_sale_lines for select to authenticated using (exists (select 1 from india_sales s where s.id = sale_id));
revoke insert, update, delete on india_sales, india_sale_lines from authenticated;   -- only through india_save_sale / india_cancel_sale
do $$
declare t text;
begin
  foreach t in array array['india_bank_accounts','india_payments','india_expenses','gst_2b'] loop
    execute format('create policy "acc_read" on %I for select to authenticated using (can(''india_accounts''))', t);
    execute format('create policy "acc_write" on %I for all to authenticated using (can(''india_accounts'')) with check (can(''india_accounts''))', t);
  end loop;
end $$;

do $$
declare f text;
begin
  foreach f in array array['india_save_purchase(jsonb)','india_delete_purchase(bigint)','india_save_release(jsonb)','india_delete_release(bigint)',
                           'india_stock_balance(date)','india_stock_ledger(bigint, date, date)','india_save_sale(jsonb)','india_cancel_sale(bigint)',
                           'gst_period_locked(date)','india_can_read()'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  34 - Group companies in Singapore + container flow
--   STAR LUCENTS (India) exports -> STAR LUCENTS PTE LTD imports into its own warehouse ->
--   sells containers to AMOKA TRADING PTE LTD (cost + margin, 9% GST) -> Amoka sells to shops.
--   Star Lucents Pte Ltd may also sell directly to shops (portal + salesman app).
--   * companies: name, UEN, GST reg / rate / inclusive, logo, bank, document prefix, default location
--   * company on every location / sales / purchase / receipt (taken from the location)
--   * own document numbers per company (e.g. SLIN26-00001) without gaps in Amoka's numbers
--   * invoice_container_to_company(): seller invoice + buyer goods receipt in one step, linked
-- Run once in Supabase SQL Editor (after 33).
-- =====================================================================

create table if not exists companies (
  id                  bigint generated always as identity primary key,
  code                text not null unique,
  name                text not null,
  address             text, phone text, email text, website text,
  reg_no              text,                       -- UEN / Co. Reg. No
  gst_registered      boolean not null default true,
  gst_reg_no          text,
  tax_rate            numeric(5,2) not null default 9,
  tax_inclusive       boolean not null default false,
  show_tax            boolean not null default true,
  logo_url            text,
  bank_name text, bank_account text, bank_branch text, paynow text,
  invoice_terms       text, receipt_footer text,
  doc_prefix          text not null default '',   -- '' = shared numbering (default company)
  default_location_id bigint,
  is_default          boolean not null default false,
  is_active           boolean not null default true,
  created_at          timestamptz not null default now()
);
alter table companies enable row level security;
drop policy if exists "companies_read" on companies;
drop policy if exists "companies_write" on companies;
create policy "companies_read" on companies for select to authenticated using (true);
create policy "companies_write" on companies for all to authenticated using (can('settings')) with check (can('settings'));
grant select, insert, update, delete on companies to authenticated;

-- Amoka = the existing company (its print details stay in Company settings); Star Lucents Pte Ltd = new
insert into companies (code, name, address, phone, reg_no, gst_registered, gst_reg_no, tax_rate, tax_inclusive, show_tax, logo_url, is_default, doc_prefix)
select 'AMOKA', s.company_name, s.address, s.phone, s.reg_no, true, s.tax_reg_no, s.tax_rate, s.tax_inclusive, s.show_tax, s.logo_url, true, ''
  from settings s where s.id = 1
on conflict (code) do nothing;
insert into companies (code, name, address, phone, reg_no, gst_registered, tax_rate, tax_inclusive, show_tax, logo_url, doc_prefix)
values ('SLPTE', 'STAR LUCENTS PTE LTD', E'11 Tuas Bay Close, #08-07/06\nWest Star, Singapore 637463', '+65 8600 3499', '201905220M',
        true, 9, false, true, '/logos/star-lucents.png', 'SL')
on conflict (code) do nothing;

alter table locations add column if not exists company_id bigint references companies(id);
update locations set company_id = (select id from companies where code = 'AMOKA') where company_id is null;
insert into locations (code, name, address, company_id)
values ('SLWH', 'Star Lucents Pte Ltd Warehouse', '11 Tuas Bay Close, #08-07/06, Singapore 637463', (select id from companies where code = 'SLPTE'))
on conflict (code) do nothing;
update companies c set default_location_id = l.id from locations l
 where c.default_location_id is null and l.company_id = c.id and (l.code = 'SLWH' or (c.is_default and l.id = (select min(id) from locations where company_id = c.id)));

-- company on documents (filled from the location)
alter table sales_docs        add column if not exists company_id bigint references companies(id);
alter table purchase_docs     add column if not exists company_id bigint references companies(id);
alter table receipts          add column if not exists company_id bigint references companies(id);
alter table supplier_payments add column if not exists company_id bigint references companies(id);
update sales_docs        set company_id = (select id from companies where is_default) where company_id is null;
update purchase_docs     set company_id = (select id from companies where is_default) where company_id is null;
update receipts          set company_id = (select id from companies where is_default) where company_id is null;
update supplier_payments set company_id = (select id from companies where is_default) where company_id is null;
create index if not exists sales_docs_company_idx on sales_docs (company_id, type, doc_date desc);

alter table sales_docs    add column if not exists linked_purchase_id bigint references purchase_docs(id);
alter table purchase_docs add column if not exists linked_sale_id     bigint references sales_docs(id);
alter table stock_intakes add column if not exists sold_invoice_id    bigint references sales_docs(id);
-- Star Lucents Pte Ltd landed cost per unit (container pricing); Amoka's own cost stays in products.cost_price
alter table products add column if not exists import_cost numeric(14,4) not null default 0;

/**
 * Company + own numbering. The shared number just taken by next_doc_no() is given back
 * (only when it is the last one issued) and the company's own series is used instead.
 */
create or replace function company_doc_number(p_company bigint, p_key text, p_taken text) returns text
language plpgsql security definer set search_path = public as $$
declare c companies%rowtype; v_prefix text; v_no bigint;
begin
  select * into c from companies where id = p_company;
  if c.id is null or c.is_default or coalesce(c.doc_prefix, '') = '' then return p_taken; end if;
  select prefix, next_no into v_prefix, v_no from doc_sequences where key = p_key for update;
  if v_prefix is not null and p_taken = v_prefix || to_char(now() at time zone 'Asia/Singapore', 'YY') || '-' || lpad((v_no - 1)::text, 5, '0') then
    update doc_sequences set next_no = next_no - 1 where key = p_key;
  end if;
  insert into doc_sequences (key, prefix) values (c.code || ':' || p_key, c.doc_prefix || coalesce(v_prefix, p_key)) on conflict (key) do nothing;
  return next_doc_no(c.code || ':' || p_key);
end $$;
revoke execute on function company_doc_number(bigint, text, text) from public, anon, authenticated;

create or replace function trg_company_doc() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.company_id is null then new.company_id := (select company_id from locations where id = new.location_id); end if;
  if new.company_id is null then new.company_id := (select id from companies where is_default); end if;
  new.doc_no := company_doc_number(new.company_id, case when tg_table_name = 'purchase_docs' then 'P_' || new.type else new.type end, new.doc_no);
  return new;
end $$;
create or replace function trg_company_receipt() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.company_id is null then new.company_id := (select company_id from locations where id = new.location_id); end if;
  if new.company_id is null then new.company_id := (select id from companies where is_default); end if;
  new.receipt_no := company_doc_number(new.company_id, 'RECEIPT', new.receipt_no);
  return new;
end $$;
create or replace function trg_company_payment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.company_id is null then new.company_id := (select id from companies where is_default); end if;
  return new;
end $$;
drop trigger if exists sales_docs_company on sales_docs;
create trigger sales_docs_company before insert on sales_docs for each row execute function trg_company_doc();
drop trigger if exists purchase_docs_company on purchase_docs;
create trigger purchase_docs_company before insert on purchase_docs for each row execute function trg_company_doc();
drop trigger if exists receipts_company on receipts;
create trigger receipts_company before insert on receipts for each row execute function trg_company_receipt();
drop trigger if exists supplier_payments_company on supplier_payments;
create trigger supplier_payments_company before insert on supplier_payments for each row execute function trg_company_payment();
revoke execute on function trg_company_doc() from public, anon, authenticated;
revoke execute on function trg_company_receipt() from public, anon, authenticated;
revoke execute on function trg_company_payment() from public, anon, authenticated;

-- ---------- GST per company: calc_doc gets an optional rate (null = old behaviour from Company settings)
drop function if exists calc_doc(jsonb, numeric, boolean);

create or replace function calc_doc(p_lines jsonb, p_discount numeric, p_tax_inclusive boolean, p_rate numeric default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_rate numeric := coalesce(p_rate, (select tax_rate from settings where id = 1));
  v_incl boolean := case when p_rate is not null then coalesce(p_tax_inclusive, false)
                         else coalesce(p_tax_inclusive, false) or coalesce((select tax_inclusive from settings where id = 1), false) end;
  v_lines jsonb := '[]'::jsonb;
  v_gross numeric := 0; v_disc numeric; v_ratio numeric; v_tax numeric := 0; v_net numeric;
  l jsonb; p products%rowtype; v_lt numeric; v_lr numeric; i int := 0;
begin
  if p_lines is null or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one product';
  end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    select * into p from products where id = (l->>'product_id')::bigint;
    if not found then raise exception 'Product % not found', l->>'product_id'; end if;
    if coalesce((l->>'qty')::numeric, 0) <= 0 then raise exception 'Qty must be more than 0 for %', p.name; end if;
    if coalesce((l->>'price')::numeric, 0) < 0 then raise exception 'Price cannot be negative for %', p.name; end if;
    i := i + 1;
    v_lt := round((l->>'qty')::numeric * (l->>'price')::numeric - coalesce((l->>'discount')::numeric, 0), 2);
    v_lr := case when p.taxable then v_rate else 0 end;
    v_gross := v_gross + v_lt;
    v_lines := v_lines || jsonb_build_object(
      'line_no', i, 'product_id', p.id,
      'description', coalesce(nullif(l->>'description', ''), p.name),
      'qty', (l->>'qty')::numeric, 'price', (l->>'price')::numeric,
      'discount', round(coalesce((l->>'discount')::numeric, 0), 2),
      'tax_rate', v_lr, 'line_total', v_lt, 'cost', p.cost_price);
  end loop;

  v_disc := round(least(greatest(coalesce(p_discount, 0), 0), greatest(v_gross, 0)), 2);
  v_ratio := case when v_gross = 0 then 1 else (v_gross - v_disc) / v_gross end;
  select coalesce(sum(case when v_incl
           then (x->>'line_total')::numeric * v_ratio * (x->>'tax_rate')::numeric / (100 + (x->>'tax_rate')::numeric)
           else (x->>'line_total')::numeric * v_ratio * (x->>'tax_rate')::numeric / 100 end), 0)
    into v_tax from jsonb_array_elements(v_lines) x;
  v_tax := round(v_tax, 2);
  v_net := round(v_gross - v_disc, 2);
  return jsonb_build_object(
    'lines', v_lines, 'discount', v_disc, 'tax', v_tax,
    'subtotal', case when v_incl then v_net - v_tax else v_net end,
    'total', case when v_incl then v_net else v_net + v_tax end);
end $$;

-- create_sales_doc: GST of the company that owns the location (Amoka unchanged)
create or replace function create_sales_doc(p jsonb, p_pos boolean default false, p_session bigint default null)
returns sales_docs
language plpgsql security definer set search_path = public as $$
declare
  v_type text := p->>'type';
  v_loc bigint := coalesce((p->>'location_id')::bigint, app_location());
  v_cust bigint := (p->>'customer_id')::bigint;
  v_src sales_docs%rowtype;
  v_customer customers%rowtype;
  v_set settings%rowtype;
  v_calc jsonb; v_doc sales_docs%rowtype; v_no text;
  v_date timestamptz := coalesce((p->>'doc_date')::timestamptz, now());
  v_due date := (p->>'due_date')::date;
  v_sign int; v_mtype text; l jsonb; pay jsonb;
  v_remaining numeric; v_applied numeric; v_credit numeric;
  v_paying numeric; v_cs jsonb; v_comp companies%rowtype;
begin
  if v_type not in ('QUOTE','ORDER','INVOICE','DELIVERY','RETURN') then raise exception 'Invalid document type'; end if;
  perform assert_can(case when p_pos then 'pos' else sales_area(v_type) end);
  if v_loc is null then raise exception 'Select a location'; end if;
  if v_cust is null and not p_pos then raise exception 'Select a customer'; end if;

  -- Mobile offline sync: same client_ref = same document, never duplicated.
  if p->>'client_ref' is not null then
    select * into v_doc from sales_docs where client_ref = p->>'client_ref';
    if found then return v_doc; end if;
  end if;

  if v_cust is not null then
    select * into v_customer from customers where id = v_cust;
    if not found then raise exception 'Customer not found'; end if;
  end if;

  if p->>'source_id' is not null then
    select * into v_src from sales_docs where id = (p->>'source_id')::bigint for update;
    if not found then raise exception 'Source document not found'; end if;
    if v_src.status <> 'OPEN' then raise exception '% is % and cannot be converted', v_src.doc_no, lower(v_src.status); end if;
    if not sales_can_convert(v_src.type, v_type) then raise exception 'Cannot create % from %', v_type, v_src.type; end if;
    if v_src.customer_id is distinct from v_cust then raise exception 'Customer must match the source document'; end if;
  end if;

  select * into v_set from settings where id = 1;
  select c.* into v_comp from companies c join locations l on l.company_id = c.id where l.id = v_loc;
  if v_comp.id is null or v_comp.is_default then
    v_calc := calc_doc(p->'lines', (p->>'discount')::numeric, v_set.tax_inclusive);
  else
    v_calc := calc_doc(p->'lines', (p->>'discount')::numeric, v_comp.tax_inclusive, case when v_comp.gst_registered then v_comp.tax_rate else 0 end);
  end if;
  -- Credit control: only for invoices that are (partly) on credit.
  if v_type = 'INVOICE' and v_cust is not null and not can('credit_override') then
    select coalesce(sum((x->>'amount')::numeric), 0) into v_paying from jsonb_array_elements(coalesce(p->'payments', '[]')) x;
    if (v_calc->>'total')::numeric - v_paying > 0.004 then
      v_cs := customer_credit_status(v_cust, (v_calc->>'total')::numeric - least(v_paying, (v_calc->>'total')::numeric));
      if (v_cs->>'blocked')::boolean then
        raise exception 'CREDIT_BLOCK: %', v_cs->>'message' using errcode = 'P0001';
      end if;
    end if;
  end if;

  if v_due is null and v_type = 'INVOICE' and coalesce(v_customer.terms_days, 0) > 0 then
    v_due := (v_date + make_interval(days => v_customer.terms_days))::date;
  end if;

  v_no := next_doc_no(v_type);
  insert into sales_docs (doc_no, type, doc_date, due_date, customer_id, location_id, user_id, source_id,
                          ref_no, notes, subtotal, discount, tax, total, is_pos, client_ref, signature_url)
  values (v_no, v_type, v_date, v_due, v_cust, v_loc, auth.uid(), v_src.id,
          p->>'ref_no', p->>'notes', (v_calc->>'subtotal')::numeric, (v_calc->>'discount')::numeric,
          (v_calc->>'tax')::numeric, (v_calc->>'total')::numeric, p_pos, p->>'client_ref', p->>'signature_url')
  returning * into v_doc;
  v_no := v_doc.doc_no;   -- company numbering may have changed it

  insert into sales_lines (doc_id, line_no, product_id, description, qty, price, discount, tax_rate, line_total, cost)
  select v_doc.id, x.line_no, x.product_id, x.description, x.qty, x.price, x.discount, x.tax_rate, x.line_total, x.cost
  from jsonb_to_recordset(v_calc->'lines') as x(line_no int, product_id bigint, description text, qty numeric,
       price numeric, discount numeric, tax_rate numeric, line_total numeric, cost numeric);

  -- Stock: invoices take stock out, returns put it back.
  v_sign := case v_type when 'INVOICE' then -1 when 'RETURN' then 1 else 0 end;
  v_mtype := case v_type when 'INVOICE' then 'SALE' else 'SALE_RETURN' end;
  if v_sign <> 0 then
    for l in select * from jsonb_array_elements(v_calc->'lines') loop
      perform move_stock((l->>'product_id')::bigint, v_loc, v_sign * (l->>'qty')::numeric, v_mtype, v_no);
    end loop;
  end if;

  if v_src.id is not null then
    if (v_src.type, v_type) in (('QUOTE','ORDER'),('QUOTE','INVOICE'),('ORDER','INVOICE')) then
      update sales_docs set status = 'CONVERTED', updated_at = now() where id = v_src.id;
    end if;
    if v_src.type = 'INVOICE' and v_type = 'RETURN' then
      v_credit := least(v_doc.total, greatest(v_src.total - v_src.paid - v_src.credited, 0));
      if v_credit > 0 then
        update sales_docs set credited = credited + v_credit, updated_at = now() where id = v_src.id;
      end if;
    end if;
  end if;

  if jsonb_array_length(coalesce(p->'payments', '[]')) > 0 then
    if v_type <> 'INVOICE' then raise exception 'Payments can only be taken on invoices'; end if;
    v_remaining := v_doc.total;
    for pay in select * from jsonb_array_elements(p->'payments') loop
      v_applied := round(least((pay->>'amount')::numeric, v_remaining), 2);
      continue when v_applied <= 0;
      v_remaining := v_remaining - v_applied;
      perform create_receipt(jsonb_build_object(
        'customer_id', v_cust, 'location_id', v_loc, 'paymode_id', pay->'paymode_id', 'amount', v_applied,
        'reference', pay->>'reference', 'cheque_no', pay->>'cheque_no', 'session_id', p_session,
        'allocations', jsonb_build_array(jsonb_build_object('doc_id', v_doc.id, 'amount', v_applied))));
    end loop;
  end if;

  select * into v_doc from sales_docs where id = v_doc.id;
  return v_doc;
end $$;

create or replace function update_sales_doc(p_id bigint, p jsonb) returns sales_docs
language plpgsql security definer set search_path = public as $$
declare v_doc sales_docs%rowtype; v_calc jsonb; v_comp companies%rowtype;
begin
  select * into v_doc from sales_docs where id = p_id for update;
  if not found then raise exception 'Document not found'; end if;
  perform assert_can(sales_area(v_doc.type));
  if v_doc.type not in ('QUOTE','ORDER') or v_doc.status <> 'OPEN' then
    raise exception 'Only open quotes and orders can be edited';
  end if;
  if app_role() = 'SALESMAN' and v_doc.user_id <> auth.uid() then raise exception 'Not your document'; end if;
  select c.* into v_comp from companies c where c.id = v_doc.company_id;
  if v_comp.id is null or v_comp.is_default then
    v_calc := calc_doc(p->'lines', (p->>'discount')::numeric, (select tax_inclusive from settings where id = 1));
  else
    v_calc := calc_doc(p->'lines', (p->>'discount')::numeric, v_comp.tax_inclusive, case when v_comp.gst_registered then v_comp.tax_rate else 0 end);
  end if;
  delete from sales_lines where doc_id = p_id;
  insert into sales_lines (doc_id, line_no, product_id, description, qty, price, discount, tax_rate, line_total, cost)
  select p_id, x.line_no, x.product_id, x.description, x.qty, x.price, x.discount, x.tax_rate, x.line_total, x.cost
  from jsonb_to_recordset(v_calc->'lines') as x(line_no int, product_id bigint, description text, qty numeric,
       price numeric, discount numeric, tax_rate numeric, line_total numeric, cost numeric);
  update sales_docs set
    customer_id = coalesce((p->>'customer_id')::bigint, customer_id),
    doc_date = coalesce((p->>'doc_date')::timestamptz, doc_date),
    due_date = case when p ? 'due_date' then (p->>'due_date')::date else due_date end,
    ref_no = p->>'ref_no', notes = p->>'notes',
    subtotal = (v_calc->>'subtotal')::numeric, discount = (v_calc->>'discount')::numeric,
    tax = (v_calc->>'tax')::numeric, total = (v_calc->>'total')::numeric, updated_at = now()
  where id = p_id returning * into v_doc;
  return v_doc;
end $$;

-- ---------- container sale between group companies (seller invoice + buyer goods receipt)
/**
 * p: {seller_company_id, buyer_company_id, buyer_location_id?, intake_id?, margin_pct, invoice_date?, notes?,
 *     lines:[{product_id, qty, cost}]}      price = cost x (1 + margin %)
 * Seller invoice from the seller's warehouse (its GST), buyer GRN into the buyer's warehouse with the same total.
 */
create or replace function invoice_container_to_company(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s companies%rowtype; b companies%rowtype; v_cust bigint; v_sup bigint; v_lines jsonb := '[]'::jsonb; l jsonb;
  v_margin numeric := coalesce(nullif(p->>'margin_pct','')::numeric, 0); v_price numeric; v_sale sales_docs%rowtype; v_grn purchase_docs%rowtype;
  v_buyer_loc bigint; v_intake stock_intakes%rowtype;
begin
  perform assert_can('sales_invoice');
  perform assert_can('purchase');
  select * into s from companies where id = (p->>'seller_company_id')::bigint;
  select * into b from companies where id = (p->>'buyer_company_id')::bigint;
  if s.id is null or b.id is null or s.id = b.id then raise exception 'Choose the selling and the buying company'; end if;
  if s.default_location_id is null then raise exception '% has no warehouse location', s.name; end if;
  v_buyer_loc := coalesce(nullif(p->>'buyer_location_id','')::bigint, b.default_location_id);
  if v_buyer_loc is null then raise exception '% has no warehouse location', b.name; end if;
  if nullif(p->>'intake_id','') is not null then
    select * into v_intake from stock_intakes where id = (p->>'intake_id')::bigint for update;
    if v_intake.sold_invoice_id is not null and exists (select 1 from sales_docs where id = v_intake.sold_invoice_id and status <> 'VOID') then
      raise exception 'This container is already invoiced';
    end if;
  end if;
  -- buyer as customer of the seller, seller as supplier of the buyer
  select id into v_cust from customers where code = b.code;
  if v_cust is null then
    insert into customers (code, name, address, phone, tax_reg_no) values (b.code, b.name, b.address, b.phone, b.gst_reg_no) returning id into v_cust;
  end if;
  select id into v_sup from suppliers where code = s.code;
  if v_sup is null then
    insert into suppliers (code, name, address, phone, tax_reg_no) values (s.code, s.name, s.address, s.phone, s.gst_reg_no) returning id into v_sup;
  end if;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    continue when coalesce((l->>'qty')::numeric, 0) <= 0;
    v_price := round(coalesce((l->>'cost')::numeric, 0) * (1 + v_margin / 100), 2);
    v_lines := v_lines || jsonb_build_object('product_id', l->'product_id', 'qty', (l->>'qty')::numeric, 'price', v_price);
    if coalesce((l->>'cost')::numeric, 0) > 0 then update products set import_cost = (l->>'cost')::numeric where id = (l->>'product_id')::bigint; end if;
  end loop;
  if jsonb_array_length(v_lines) = 0 then raise exception 'Nothing to invoice'; end if;
  v_sale := create_sales_doc(jsonb_build_object('type', 'INVOICE', 'customer_id', v_cust, 'location_id', s.default_location_id,
              'doc_date', coalesce(nullif(p->>'invoice_date',''), now()::text), 'ref_no', v_intake.intake_no,
              'notes', coalesce(nullif(p->>'notes',''), 'Container ' || coalesce(v_intake.container_no, v_intake.intake_no, '')), 'lines', v_lines), false, null);
  v_grn := create_purchase_doc(jsonb_build_object('type', 'GRN', 'supplier_id', v_sup, 'location_id', v_buyer_loc, 'ref_no', v_sale.doc_no,
              'doc_date', v_sale.doc_date, 'notes', 'From ' || s.name || ' invoice ' || v_sale.doc_no, 'update_cost', true,
              'lines', (select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'qty', x.qty,
                         'price', round(x.line_total * (case when v_sale.subtotal > 0 then v_sale.total / v_sale.subtotal else 1 end) / x.qty, 2)))
                        from sales_lines x where x.doc_id = v_sale.id)));
  -- the buyer owes exactly the seller's invoice total
  update purchase_docs set subtotal = v_sale.subtotal, tax = v_sale.tax, total = v_sale.total, linked_sale_id = v_sale.id
   where id = v_grn.id returning * into v_grn;
  update sales_docs set linked_purchase_id = v_grn.id where id = v_sale.id returning * into v_sale;
  if v_intake.id is not null then update stock_intakes set sold_invoice_id = v_sale.id where id = v_intake.id; end if;
  return jsonb_build_object('sale', to_jsonb(v_sale), 'grn', to_jsonb(v_grn));
end $$;
revoke execute on function invoice_container_to_company(jsonb) from public, anon;
grant execute on function invoice_container_to_company(jsonb) to authenticated;

-- A group invoice can only be voided after the buyer's goods receipt is voided (stock / payable stay consistent).
create or replace function trg_sales_void_linked() returns trigger
language plpgsql security definer set search_path = public as $$
declare g purchase_docs%rowtype;
begin
  if new.status = 'VOID' and old.status <> 'VOID' and old.linked_purchase_id is not null then
    select * into g from purchase_docs where id = old.linked_purchase_id;
    if g.id is not null and g.status <> 'VOID' then
      raise exception 'Void the goods receipt % in the buying company first.', g.doc_no;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists sales_docs_void_linked on sales_docs;
create trigger sales_docs_void_linked before update on sales_docs for each row execute function trg_sales_void_linked();
revoke execute on function trg_sales_void_linked() from public, anon, authenticated;

-- Exporter / Finance / Operations may read the company list (headers on documents)
notify pgrst, 'reload schema';


-- =====================================================================
-- amoka.retail ERP & POS  |  35 - Singapore accounts (double-entry) for each group company
--   Star Lucents Pte Ltd and Amoka Trading Pte Ltd: own chart of accounts, general ledger,
--   bills (expenses, import of goods, import GST on permits), automatic posting from sales /
--   receipts / purchases / supplier payments / vouchers, GST F5 quarters with lock, settings
--   (financial year end, GST quarters, corporate tax). FYE 31 Dec, GST quarters Jan-Mar ...
-- Run once in Supabase SQL Editor (after 34).
-- =====================================================================

insert into role_permissions (area, role) values ('sg_accounts', 'ADMIN'), ('sg_accounts', 'ACCOUNTS'), ('sg_accounts', 'FINANCE')
on conflict do nothing;

-- ---------------------------------------------------------------- settings
create table if not exists sg_settings (
  company_id         bigint primary key references companies(id) on delete cascade,
  fye_month          int not null default 12 check (fye_month between 1 and 12),     -- financial year ends in this month
  gst_quarter_start  int not null default 1  check (gst_quarter_start between 1 and 3), -- 1 = Jan-Mar, Apr-Jun ...
  startup_exemption  boolean not null default false,                                   -- new start-up tax exemption (first 3 YAs)
  cit_rebate_pct     numeric(5,2) not null default 0,                                  -- corporate income tax rebate of the YA
  cit_rebate_cap     numeric(14,2) not null default 0,
  updated_at         timestamptz not null default now()
);
insert into sg_settings (company_id) select id from companies on conflict do nothing;

-- ---------------------------------------------------------------- chart of accounts
create table if not exists sg_accounts (
  id          bigint generated always as identity primary key,
  company_id  bigint not null references companies(id) on delete cascade,
  code        text not null,
  name        text not null,
  type        text not null check (type in ('ASSET','LIABILITY','EQUITY','INCOME','EXPENSE')),
  sub_type    text,          -- system role: CASH, BANK, AR, AP, INVENTORY, GST_INPUT, GST_OUTPUT, RETAINED, SALES, COGS, OTHER_EXP ...
  bank_id     bigint references banks(id),   -- receipts / payments through this bank go to this account
  is_active   boolean not null default true,
  unique (company_id, code)
);
create or replace function sg_seed_chart(p_company bigint) returns void
language sql security definer set search_path = public as $$
  insert into sg_accounts (company_id, code, name, type, sub_type)
  select p_company, x.code, x.name, x.type, x.sub from (values
    ('1000','Cash on hand','ASSET','CASH'), ('1010','Bank','ASSET','BANK'), ('1100','Trade debtors','ASSET','AR'),
    ('1200','Inventory','ASSET','INVENTORY'), ('1300','GST input tax','ASSET','GST_INPUT'), ('1400','Deposits & prepayments','ASSET',null),
    ('1500','Plant, equipment & vehicles','ASSET',null), ('1510','Accumulated depreciation','ASSET',null),
    ('2000','Trade creditors','LIABILITY','AP'), ('2100','GST output tax','LIABILITY','GST_OUTPUT'), ('2200','GST payable to IRAS','LIABILITY','GST_CONTROL'),
    ('2300','Accruals','LIABILITY',null), ('2400','Income tax payable','LIABILITY',null), ('2500','Amount due to director','LIABILITY',null),
    ('3000','Share capital','EQUITY',null), ('3100','Retained earnings','EQUITY','RETAINED'),
    ('4000','Sales','INCOME','SALES'), ('4100','Other income','INCOME',null),
    ('5000','Cost of goods sold','EXPENSE','COGS'), ('5100','Freight, duty & import charges','EXPENSE',null), ('5200','Stock write-off','EXPENSE',null),
    ('6000','Rent','EXPENSE',null), ('6100','Salaries & CPF','EXPENSE',null), ('6200','Utilities','EXPENSE',null), ('6300','Transport & fuel','EXPENSE',null),
    ('6400','Marketing','EXPENSE',null), ('6500','Bank charges','EXPENSE',null), ('6600','Professional fees','EXPENSE',null),
    ('6700','Insurance','EXPENSE',null), ('6800','Depreciation','EXPENSE',null), ('6900','Miscellaneous expenses','EXPENSE','OTHER_EXP'),
    ('7000','Income tax expense','EXPENSE',null)
  ) as x(code, name, type, sub)
  on conflict (company_id, code) do nothing
$$;
select sg_seed_chart(id) from companies;

create or replace function sg_acc(p_company bigint, p_sub text) returns bigint
language sql stable security definer set search_path = public as $$
  select id from sg_accounts where company_id = p_company and sub_type = p_sub order by code limit 1
$$;

-- ---------------------------------------------------------------- journals
create table if not exists sg_journals (
  id          bigint generated always as identity primary key,
  company_id  bigint not null references companies(id) on delete cascade,
  journal_no  text not null,
  jdate       date not null,
  source      text not null,        -- SALE, RETURN, RECEIPT, GRN, PRETURN, SPAY, VOUCHER, BILL, MANUAL, OPENING
  source_id   bigint,
  ref         text,
  narration   text,
  fingerprint text,
  created_by  uuid references profiles(id) default auth.uid(),
  created_at  timestamptz not null default now()
);
create unique index if not exists sg_journals_source_uq on sg_journals (company_id, source, source_id) where source_id is not null;
create index if not exists sg_journals_date_idx on sg_journals (company_id, jdate);
create table if not exists sg_journal_lines (
  id           bigint generated always as identity primary key,
  journal_id   bigint not null references sg_journals(id) on delete cascade,
  account_id   bigint not null references sg_accounts(id),
  debit        numeric(16,2) not null default 0 check (debit >= 0),
  credit       numeric(16,2) not null default 0 check (credit >= 0),
  party_type   text,                 -- CUSTOMER / SUPPLIER
  party_id     bigint,
  memo         text,
  cleared_date date                  -- bank reconciliation
);
create index if not exists sg_journal_lines_acc_idx on sg_journal_lines (account_id);

-- ---------------------------------------------------------------- bills (expenses, imports, import GST)
create table if not exists sg_bills (
  id              bigint generated always as identity primary key,
  company_id      bigint not null references companies(id),
  bill_no         text,
  bill_date       date not null default current_date,
  kind            text not null default 'EXPENSE' check (kind in ('EXPENSE','IMPORT_GOODS','IMPORT_GST')),
  supplier_id     bigint references suppliers(id),
  supplier_name   text,
  account_id      bigint references sg_accounts(id),      -- expense account (EXPENSE)
  amount          numeric(16,2) not null default 0,       -- without GST (IMPORT_GST: value on the permit)
  gst_code        text not null default 'TX' check (gst_code in ('TX','IM','BL','NR','ZP','OP')),
                                                          -- TX 9% claimable, IM import GST, BL blocked, NR non-registered supplier, ZP zero-rated, OP out of scope
  gst_amount      numeric(16,2) not null default 0,
  total           numeric(16,2) not null default 0,
  permit_no       text,
  paid_account_id bigint references sg_accounts(id),      -- paid immediately from this bank/cash account
  paid_date       date,
  notes           text,
  created_by      uuid references profiles(id) default auth.uid(),
  created_at      timestamptz not null default now()
);
create or replace function trg_sg_bill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'IMPORT_GST' then new.gst_code := 'IM'; end if;
  if new.kind = 'IMPORT_GOODS' then new.gst_code := 'OP'; new.gst_amount := 0; end if;
  if new.gst_code in ('NR','OP','ZP') then new.gst_amount := 0; end if;
  new.total := case when new.kind = 'IMPORT_GST' then new.gst_amount else new.amount + new.gst_amount end;
  if sg_period_locked(new.company_id, new.bill_date) or (tg_op = 'UPDATE' and sg_period_locked(old.company_id, old.bill_date)) then
    raise exception 'GST quarter is locked (F5 filed). Unlock it in Finance settings first.';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------- GST F5 quarters
create table if not exists sg_gst_returns (
  company_id   bigint not null references companies(id) on delete cascade,
  period_start date not null,
  period_end   date not null,
  filed_on     date,
  ack_no       text,
  boxes        jsonb,                -- snapshot of the filed figures
  locked       boolean not null default false,
  primary key (company_id, period_start)
);
create or replace function sg_period_locked(p_company bigint, d date) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select bool_or(locked) from sg_gst_returns where company_id = p_company and d between period_start and period_end), false)
$$;
drop trigger if exists sg_bills_calc on sg_bills;
create trigger sg_bills_calc before insert or update on sg_bills for each row execute function trg_sg_bill();
create or replace function trg_sg_bill_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if sg_period_locked(old.company_id, old.bill_date) then raise exception 'GST quarter is locked (F5 filed).'; end if;
  delete from sg_journals where company_id = old.company_id and source = 'BILL' and source_id = old.id;
  return old;
end $$;
drop trigger if exists sg_bills_delete on sg_bills;
create trigger sg_bills_delete before delete on sg_bills for each row execute function trg_sg_bill_delete();

-- Star Lucents Pte Ltd's cost of sales = its import (landed) cost, not Amoka's purchase cost
create or replace function trg_sales_line_cost() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_default boolean; v_imp numeric;
begin
  select c.is_default into v_default from sales_docs d join companies c on c.id = d.company_id where d.id = new.doc_id;
  if v_default is false then
    select import_cost into v_imp from products where id = new.product_id;
    if coalesce(v_imp, 0) > 0 then new.cost := v_imp; end if;
  end if;
  return new;
end $$;
drop trigger if exists sales_lines_cost on sales_lines;
create trigger sales_lines_cost before insert on sales_lines for each row execute function trg_sales_line_cost();

-- ---------------------------------------------------------------- posting engine
/** Write one journal (replaces the existing one for the same source). lines: [{acc, dr, cr, party_type?, party_id?, memo?}] */
create or replace function sg_write_journal(p_company bigint, p_source text, p_source_id bigint, p_date date, p_no text, p_ref text,
                                            p_narr text, p_fp text, p_lines jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare j bigint; l jsonb; dr numeric := 0; cr numeric := 0;
begin
  delete from sg_journals where company_id = p_company and source = p_source and source_id = p_source_id;
  insert into sg_journals (company_id, journal_no, jdate, source, source_id, ref, narration, fingerprint)
  values (p_company, p_no, p_date, p_source, p_source_id, p_ref, p_narr, p_fp) returning id into j;
  for l in select * from jsonb_array_elements(p_lines) loop
    continue when coalesce((l->>'dr')::numeric, 0) = 0 and coalesce((l->>'cr')::numeric, 0) = 0;
    if (l->>'acc') is null then raise exception 'Account missing in the chart (%)', p_no; end if;
    insert into sg_journal_lines (journal_id, account_id, debit, credit, party_type, party_id, memo)
    values (j, (l->>'acc')::bigint, round(coalesce((l->>'dr')::numeric, 0), 2), round(coalesce((l->>'cr')::numeric, 0), 2),
            l->>'party_type', nullif(l->>'party_id','')::bigint, l->>'memo');
    dr := dr + round(coalesce((l->>'dr')::numeric, 0), 2); cr := cr + round(coalesce((l->>'cr')::numeric, 0), 2);
  end loop;
  if abs(dr - cr) > 0.009 then raise exception 'Journal % does not balance (Dr % / Cr %)', p_no, dr, cr; end if;
end $$;

/** Bank / cash account for a paymode + bank. */
create or replace function sg_money_acc(p_company bigint, p_paymode bigint, p_bank bigint) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select id from sg_accounts where company_id = p_company and bank_id = p_bank and p_bank is not null limit 1),
    case when (select is_cash from paymodes where id = p_paymode) then sg_acc(p_company, 'CASH') end,
    sg_acc(p_company, 'BANK'))
$$;

/**
 * Bring the ledger of one company up to date with its documents (idempotent).
 * Documents in a locked GST quarter are not re-posted. Returns the number of journals written.
 */
create or replace function sg_sync(p_company bigint) returns int
language plpgsql security definer set search_path = public as $$
declare
  n int := 0; d record; fp text; v_cost numeric; v_ar bigint; v_ap bigint; v_inv bigint; v_gi bigint; v_go bigint; v_sales bigint; v_cogs bigint;
  v_default boolean; acc bigint; lines jsonb; v_money bigint;
begin
  if not can('sg_accounts') then raise exception 'You do not have permission for Singapore accounts' using errcode = '42501'; end if;
  perform sg_seed_chart(p_company);
  insert into sg_settings (company_id) values (p_company) on conflict do nothing;
  select is_default into v_default from companies where id = p_company;
  v_ar := sg_acc(p_company, 'AR'); v_ap := sg_acc(p_company, 'AP'); v_inv := sg_acc(p_company, 'INVENTORY');
  v_gi := sg_acc(p_company, 'GST_INPUT'); v_go := sg_acc(p_company, 'GST_OUTPUT'); v_sales := sg_acc(p_company, 'SALES'); v_cogs := sg_acc(p_company, 'COGS');

  -- remove journals whose document was voided / deleted (not in locked quarters)
  delete from sg_journals j where j.company_id = p_company and j.source in ('SALE','RETURN') and not sg_period_locked(p_company, j.jdate)
     and not exists (select 1 from sales_docs s where s.id = j.source_id and s.status <> 'VOID' and s.company_id = p_company);
  delete from sg_journals j where j.company_id = p_company and j.source = 'RECEIPT' and not sg_period_locked(p_company, j.jdate)
     and not exists (select 1 from receipts r where r.id = j.source_id and r.status = 'ACTIVE' and r.company_id = p_company);
  delete from sg_journals j where j.company_id = p_company and j.source in ('GRN','PRETURN') and not sg_period_locked(p_company, j.jdate)
     and not exists (select 1 from purchase_docs x where x.id = j.source_id and x.status <> 'VOID' and x.company_id = p_company);
  delete from sg_journals j where j.company_id = p_company and j.source = 'SPAY' and not sg_period_locked(p_company, j.jdate)
     and not exists (select 1 from supplier_payments x where x.id = j.source_id and x.status = 'ACTIVE' and x.company_id = p_company);
  delete from sg_journals j where j.company_id = p_company and j.source = 'VOUCHER' and not sg_period_locked(p_company, j.jdate)
     and not exists (select 1 from vouchers x where x.id = j.source_id and x.status = 'ACTIVE' and v_default);

  -- sales invoices & returns
  for d in select s.*, (s.doc_date at time zone 'Asia/Singapore')::date as dd from sales_docs s
           where s.company_id = p_company and s.type in ('INVOICE','RETURN') and s.status <> 'VOID' loop
    continue when sg_period_locked(p_company, d.dd);
    select round(coalesce(sum(qty * cost), 0), 2) into v_cost from sales_lines where doc_id = d.id;
    fp := md5(concat_ws('|', d.total, d.tax, d.dd, d.customer_id, v_cost, d.restock));
    continue when exists (select 1 from sg_journals where company_id = p_company and source = case when d.type = 'INVOICE' then 'SALE' else 'RETURN' end and source_id = d.id and fingerprint = fp);
    if d.type = 'INVOICE' then
      lines := jsonb_build_array(
        jsonb_build_object('acc', v_ar, 'dr', d.total, 'party_type', 'CUSTOMER', 'party_id', d.customer_id),
        jsonb_build_object('acc', v_sales, 'cr', d.total - d.tax),
        jsonb_build_object('acc', v_go, 'cr', d.tax),
        jsonb_build_object('acc', v_cogs, 'dr', v_cost),
        jsonb_build_object('acc', v_inv, 'cr', v_cost));
      perform sg_write_journal(p_company, 'SALE', d.id, d.dd, d.doc_no, d.ref_no, 'Sales invoice', fp, lines);
    else
      lines := jsonb_build_array(
        jsonb_build_object('acc', v_ar, 'cr', d.total, 'party_type', 'CUSTOMER', 'party_id', d.customer_id),
        jsonb_build_object('acc', v_sales, 'dr', d.total - d.tax),
        jsonb_build_object('acc', v_go, 'dr', d.tax));
      if coalesce(d.restock, true) then
        lines := lines || jsonb_build_array(jsonb_build_object('acc', v_inv, 'dr', v_cost), jsonb_build_object('acc', v_cogs, 'cr', v_cost));
      end if;
      perform sg_write_journal(p_company, 'RETURN', d.id, d.dd, d.doc_no, d.ref_no, 'Sales return / credit note', fp, lines);
    end if;
    n := n + 1;
  end loop;

  -- customer receipts
  for d in select r.*, (r.receipt_date at time zone 'Asia/Singapore')::date as dd from receipts r where r.company_id = p_company and r.status = 'ACTIVE' loop
    continue when sg_period_locked(p_company, d.dd);
    v_money := sg_money_acc(p_company, d.paymode_id, d.bank_id);
    fp := md5(concat_ws('|', d.amount, d.dd, d.customer_id, v_money));
    continue when exists (select 1 from sg_journals where company_id = p_company and source = 'RECEIPT' and source_id = d.id and fingerprint = fp);
    perform sg_write_journal(p_company, 'RECEIPT', d.id, d.dd, d.receipt_no, d.reference, 'Customer receipt', fp, jsonb_build_array(
      jsonb_build_object('acc', v_money, 'dr', d.amount),
      jsonb_build_object('acc', v_ar, 'cr', d.amount, 'party_type', 'CUSTOMER', 'party_id', d.customer_id)));
    n := n + 1;
  end loop;

  -- goods receipts & purchase returns
  for d in select x.*, (x.doc_date at time zone 'Asia/Singapore')::date as dd from purchase_docs x
           where x.company_id = p_company and x.type in ('GRN','RETURN') and x.status <> 'VOID' loop
    continue when sg_period_locked(p_company, d.dd);
    fp := md5(concat_ws('|', d.total, d.tax, d.dd, d.supplier_id));
    continue when exists (select 1 from sg_journals where company_id = p_company and source = case when d.type = 'GRN' then 'GRN' else 'PRETURN' end and source_id = d.id and fingerprint = fp);
    if d.type = 'GRN' then
      perform sg_write_journal(p_company, 'GRN', d.id, d.dd, d.doc_no, d.ref_no, 'Goods received', fp, jsonb_build_array(
        jsonb_build_object('acc', v_inv, 'dr', d.total - d.tax),
        jsonb_build_object('acc', v_gi, 'dr', d.tax),
        jsonb_build_object('acc', v_ap, 'cr', d.total, 'party_type', 'SUPPLIER', 'party_id', d.supplier_id)));
    else
      perform sg_write_journal(p_company, 'PRETURN', d.id, d.dd, d.doc_no, d.ref_no, 'Purchase return', fp, jsonb_build_array(
        jsonb_build_object('acc', v_inv, 'cr', d.total - d.tax),
        jsonb_build_object('acc', v_gi, 'cr', d.tax),
        jsonb_build_object('acc', v_ap, 'dr', d.total, 'party_type', 'SUPPLIER', 'party_id', d.supplier_id)));
    end if;
    n := n + 1;
  end loop;

  -- supplier payments
  for d in select x.*, (x.payment_date at time zone 'Asia/Singapore')::date as dd from supplier_payments x where x.company_id = p_company and x.status = 'ACTIVE' loop
    continue when sg_period_locked(p_company, d.dd);
    v_money := sg_money_acc(p_company, d.paymode_id, d.bank_id);
    fp := md5(concat_ws('|', d.amount, d.dd, d.supplier_id, v_money));
    continue when exists (select 1 from sg_journals where company_id = p_company and source = 'SPAY' and source_id = d.id and fingerprint = fp);
    perform sg_write_journal(p_company, 'SPAY', d.id, d.dd, d.payment_no, d.reference, 'Supplier payment', fp, jsonb_build_array(
      jsonb_build_object('acc', v_ap, 'dr', d.amount, 'party_type', 'SUPPLIER', 'party_id', d.supplier_id),
      jsonb_build_object('acc', v_money, 'cr', d.amount)));
    n := n + 1;
  end loop;

  -- old payment / receipt / expense vouchers (default company); accounts matched by code
  if v_default then
    for d in select x.*, (x.voucher_date at time zone 'Asia/Singapore')::date as dd from vouchers x where x.status = 'ACTIVE' loop
      continue when sg_period_locked(p_company, d.dd);
      v_money := sg_money_acc(p_company, d.paymode_id, d.bank_id);
      fp := md5(concat_ws('|', d.amount, d.dd, d.type, v_money, (select string_agg(account_id || ':' || amount, ',' order by id) from voucher_lines where voucher_id = d.id)));
      continue when exists (select 1 from sg_journals where company_id = p_company and source = 'VOUCHER' and source_id = d.id and fingerprint = fp);
      select coalesce(jsonb_agg(jsonb_build_object('acc', coalesce(sa.id, sg_acc(p_company, case when d.type = 'RECEIPT' then 'SALES' else 'OTHER_EXP' end)),
                     case when d.type = 'RECEIPT' then 'cr' else 'dr' end, vl.amount, 'memo', vl.description)), '[]'::jsonb)
        into lines
        from voucher_lines vl join accounts a on a.id = vl.account_id
        left join sg_accounts sa on sa.company_id = p_company and sa.code = a.code
       where vl.voucher_id = d.id;
      lines := lines || jsonb_build_array(jsonb_build_object('acc', v_money, case when d.type = 'RECEIPT' then 'dr' else 'cr' end, d.amount));
      perform sg_write_journal(p_company, 'VOUCHER', d.id, d.dd, d.voucher_no, d.reference, initcap(d.type) || ' voucher · ' || coalesce(d.party_name, ''), fp, lines);
      n := n + 1;
    end loop;
  end if;

  -- bills
  for d in select * from sg_bills b where b.company_id = p_company loop
    continue when sg_period_locked(p_company, d.bill_date);
    fp := md5(concat_ws('|', d.kind, d.amount, d.gst_amount, d.gst_code, d.bill_date, d.account_id, d.paid_account_id, d.supplier_id));
    continue when exists (select 1 from sg_journals where company_id = p_company and source = 'BILL' and source_id = d.id and fingerprint = fp);
    acc := case d.kind when 'IMPORT_GOODS' then v_inv else coalesce(d.account_id, sg_acc(p_company, 'OTHER_EXP')) end;
    if d.kind = 'IMPORT_GST' then
      lines := jsonb_build_array(jsonb_build_object('acc', v_gi, 'dr', d.gst_amount));
    else
      lines := jsonb_build_array(jsonb_build_object('acc', acc, 'dr', d.amount + case when d.gst_code in ('TX','IM') then 0 else d.gst_amount end));
      if d.gst_code in ('TX','IM') and d.gst_amount > 0 then lines := lines || jsonb_build_array(jsonb_build_object('acc', v_gi, 'dr', d.gst_amount)); end if;
    end if;
    lines := lines || jsonb_build_array(case when d.paid_account_id is not null
                        then jsonb_build_object('acc', d.paid_account_id, 'cr', d.total)
                        else jsonb_build_object('acc', v_ap, 'cr', d.total, 'party_type', 'SUPPLIER', 'party_id', d.supplier_id) end);
    perform sg_write_journal(p_company, 'BILL', d.id, d.bill_date, coalesce(d.bill_no, 'BILL-' || d.id), d.permit_no,
      case d.kind when 'IMPORT_GOODS' then 'Import of goods · ' when 'IMPORT_GST' then 'Import GST (permit) · ' else '' end || coalesce(d.supplier_name, ''), fp, lines);
    n := n + 1;
  end loop;
  return n;
end $$;

/** Manual journal. p: {company_id, jdate, narration, ref, opening?, lines:[{account_id, debit, credit, memo}]} */
create or replace function sg_save_manual_journal(p jsonb) returns sg_journals
language plpgsql security definer set search_path = public as $$
declare v sg_journals%rowtype; c companies%rowtype; l jsonb; dr numeric := 0; cr numeric := 0; v_date date := coalesce(nullif(p->>'jdate','')::date, current_date);
begin
  if not can('sg_accounts') then raise exception 'You do not have permission' using errcode = '42501'; end if;
  select * into c from companies where id = (p->>'company_id')::bigint;
  if c.id is null then raise exception 'Choose the company'; end if;
  if sg_period_locked(c.id, v_date) then raise exception 'GST quarter is locked'; end if;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    dr := dr + round(coalesce(nullif(l->>'debit','')::numeric, 0), 2); cr := cr + round(coalesce(nullif(l->>'credit','')::numeric, 0), 2);
  end loop;
  if dr = 0 or abs(dr - cr) > 0.009 then raise exception 'Debits (%) and credits (%) must be equal', dr, cr; end if;
  insert into doc_sequences (key, prefix) values (c.code || ':JV', coalesce(nullif(c.doc_prefix, ''), '') || 'JV') on conflict (key) do nothing;
  insert into sg_journals (company_id, journal_no, jdate, source, ref, narration)
  values (c.id, next_doc_no(c.code || ':JV'), v_date, case when coalesce((p->>'opening')::boolean, false) then 'OPENING' else 'MANUAL' end, p->>'ref', p->>'narration')
  returning * into v;
  insert into sg_journal_lines (journal_id, account_id, debit, credit, memo, party_type, party_id)
  select v.id, (x->>'account_id')::bigint, round(coalesce(nullif(x->>'debit','')::numeric, 0), 2), round(coalesce(nullif(x->>'credit','')::numeric, 0), 2), x->>'memo',
         nullif(x->>'party_type',''), nullif(x->>'party_id','')::bigint
    from jsonb_array_elements(p->'lines') x
   where coalesce(nullif(x->>'debit','')::numeric, 0) <> 0 or coalesce(nullif(x->>'credit','')::numeric, 0) <> 0;
  return v;
end $$;
create or replace function sg_delete_manual_journal(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v sg_journals%rowtype;
begin
  if not can('sg_accounts') then raise exception 'You do not have permission' using errcode = '42501'; end if;
  select * into v from sg_journals where id = p_id;
  if v.source not in ('MANUAL','OPENING') then raise exception 'Only manual journals can be deleted — change the document instead'; end if;
  if sg_period_locked(v.company_id, v.jdate) then raise exception 'GST quarter is locked'; end if;
  delete from sg_journals where id = p_id;
end $$;

/** Account balances (trial balance) between dates; p_from null = from the beginning. */
create or replace function sg_trial_balance(p_company bigint, p_from date, p_to date)
returns table (account_id bigint, code text, name text, type text, sub_type text, opening numeric, debit numeric, credit numeric, closing numeric)
language sql stable security definer set search_path = public as $$
  select a.id, a.code, a.name, a.type, a.sub_type,
         coalesce(sum(l.debit - l.credit) filter (where p_from is not null and j.jdate < p_from), 0),
         coalesce(sum(l.debit) filter (where (p_from is null or j.jdate >= p_from) and j.jdate <= p_to), 0),
         coalesce(sum(l.credit) filter (where (p_from is null or j.jdate >= p_from) and j.jdate <= p_to), 0),
         coalesce(sum(l.debit - l.credit) filter (where j.jdate <= p_to), 0)
  from sg_accounts a
  left join sg_journal_lines l on l.account_id = a.id
  left join sg_journals j on j.id = l.journal_id
  where a.company_id = p_company and can('sg_accounts')
  group by a.id order by a.code
$$;

-- ---------------------------------------------------------------- security
do $$
declare t text;
begin
  foreach t in array array['sg_settings','sg_accounts','sg_journals','sg_journal_lines','sg_bills','sg_gst_returns'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "sg_read" on %I', t);
    execute format('drop policy if exists "sg_write" on %I', t);
    execute format('create policy "sg_read" on %I for select to authenticated using (can(''sg_accounts''))', t);
    execute format('grant select on %I to authenticated', t);
  end loop;
end $$;
-- direct writes: settings, chart, bills, GST returns, bank-reconciliation ticks; journals only via functions
create policy "sg_write" on sg_settings for all to authenticated using (can('sg_accounts')) with check (can('sg_accounts'));
create policy "sg_write" on sg_accounts for all to authenticated using (can('sg_accounts')) with check (can('sg_accounts'));
create policy "sg_write" on sg_bills for all to authenticated using (can('sg_accounts')) with check (can('sg_accounts'));
create policy "sg_write" on sg_gst_returns for all to authenticated using (can('sg_accounts')) with check (can('sg_accounts'));
create policy "sg_write" on sg_journal_lines for update to authenticated using (can('sg_accounts')) with check (can('sg_accounts'));
grant insert, update, delete on sg_settings, sg_accounts, sg_bills, sg_gst_returns to authenticated;
grant update (cleared_date) on sg_journal_lines to authenticated;

do $$
declare f text;
begin
  foreach f in array array['sg_sync(bigint)','sg_save_manual_journal(jsonb)','sg_delete_manual_journal(bigint)','sg_trial_balance(bigint, date, date)',
                           'sg_period_locked(bigint, date)','sg_acc(bigint, text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke execute on function sg_write_journal(bigint, text, bigint, date, text, text, text, text, jsonb) from public, anon, authenticated;
revoke execute on function sg_seed_chart(bigint) from public, anon, authenticated;
revoke execute on function trg_sg_bill() from public, anon, authenticated;
revoke execute on function trg_sg_bill_delete() from public, anon, authenticated;
revoke execute on function trg_sales_line_cost() from public, anon, authenticated;

-- ---------------------------------------------------------------- GST F5 (IRAS) figures for a period
/**
 * Box 1 standard-rated supplies, 2 zero-rated, 3 exempt, 4 total, 5 taxable purchases (incl. import value on permits),
 * 6 output tax, 7 input tax (incl. import GST), 8 net GST, 13 revenue. Amounts in SGD, net of returns / credit notes.
 */
create or replace function sg_gst_f5(p_company bigint, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = public as $$
  with s as (
    select case when d.type = 'RETURN' then -1 else 1 end as sg, d.total - d.tax as net, d.tax,
           coalesce((select sum(line_total) from sales_lines where doc_id = d.id), 0) as gross,
           coalesce((select sum(line_total) from sales_lines where doc_id = d.id and tax_rate = 0), 0) as zr_gross, d.discount
    from sales_docs d
    where d.company_id = p_company and d.type in ('INVOICE','RETURN') and d.status <> 'VOID'
      and (d.doc_date at time zone 'Asia/Singapore')::date between p_from and p_to
  ), sv as (
    select sg, net, tax, case when gross > 0 then round(zr_gross * (gross - discount) / gross, 2) else 0 end as zr from s
  ), pu as (
    select case when x.type = 'RETURN' then -1 else 1 end as sg, x.total - x.tax as net, x.tax
    from purchase_docs x
    where x.company_id = p_company and x.type in ('GRN','RETURN') and x.status <> 'VOID'
      and (x.doc_date at time zone 'Asia/Singapore')::date between p_from and p_to
  ), bi as (
    select * from sg_bills where company_id = p_company and bill_date between p_from and p_to
  ), oi as (
    select coalesce(sum(l.credit - l.debit), 0) as v
    from sg_journal_lines l join sg_journals j on j.id = l.journal_id join sg_accounts a on a.id = l.account_id
    where j.company_id = p_company and j.jdate between p_from and p_to and a.type = 'INCOME' and a.sub_type is distinct from 'SALES'
  ), b as (
    select
      coalesce((select sum(sg * (net - zr)) from sv), 0) as box1,
      coalesce((select sum(sg * zr) from sv), 0) as box2,
      0::numeric as box3,
      coalesce((select sum(sg * net) from pu where tax <> 0), 0)
        + coalesce((select sum(amount) from bi where kind = 'EXPENSE' and gst_code in ('TX','ZP')), 0)
        + coalesce((select sum(amount) from bi where kind = 'IMPORT_GST'), 0) as box5,
      coalesce((select sum(sg * tax) from sv), 0) as box6,
      coalesce((select sum(sg * tax) from pu), 0)
        + coalesce((select sum(gst_amount) from bi where gst_code in ('TX','IM')), 0) as box7,
      (select v from oi) as other_income,
      (select count(*) from sv) as sales_docs, (select count(*) from pu) as purchase_docs, (select count(*) from bi) as bills
  )
  select case when can('sg_accounts') then jsonb_build_object(
    'box1', round(box1, 2), 'box2', round(box2, 2), 'box3', box3, 'box4', round(box1 + box2 + box3, 2),
    'box5', round(box5, 2), 'box6', round(box6, 2), 'box7', round(box7, 2), 'box8', round(box6 - box7, 2),
    'box13', round(box1 + box2 + box3 + other_income, 2),
    'sales_docs', sales_docs, 'purchase_docs', purchase_docs, 'bills', bills) end
  from b
$$;
revoke execute on function sg_gst_f5(bigint, date, date) from public, anon;
grant execute on function sg_gst_f5(bigint, date, date) to authenticated;

notify pgrst, 'reload schema';

-- =====================================================================
-- amoka.retail ERP & POS  |  36 - Singapore product list (Groceries / Snacks / Beverages)
--   261 products with their current selling price, in 3 main categories and their sub categories.
--   Safe to run again: products whose name already exists are skipped (their price is not changed).
-- Run once in Supabase SQL Editor.
-- =====================================================================

insert into uoms (code, name) values ('PKT','Packet'), ('BTL','Bottle'), ('JAR','Jar'), ('BAG','Bag'), ('CTN','Carton')
on conflict (code) do nothing;

insert into categories (code, name) values ('GRO','Groceries'), ('SNK','Snacks'), ('BEV','Beverages')
on conflict (code) do nothing;
insert into categories (code, name, parent_id) values
  ('GRO-GROC', 'Grocery Items', (select id from categories where code = 'GRO')),
  ('GRO-DAL', 'Dall', (select id from categories where code = 'GRO')),
  ('GRO-SPI', 'Spices', (select id from categories where code = 'GRO')),
  ('GRO-MIL', 'Millet', (select id from categories where code = 'GRO')),
  ('GRO-OIL', 'Oil', (select id from categories where code = 'GRO')),
  ('GRO-APP', 'Appalam & Vadagam', (select id from categories where code = 'GRO')),
  ('GRO-SEM', 'Anil Semiya', (select id from categories where code = 'GRO')),
  ('GRO-RIC', 'Rice', (select id from categories where code = 'GRO')),
  ('GRO-MAS', 'Aachi Masala', (select id from categories where code = 'GRO')),
  ('GRO-PIC', 'Pickles', (select id from categories where code = 'GRO')),
  ('GRO-WHS', 'Wholesale Products', (select id from categories where code = 'GRO')),
  ('SNK-CAN', 'Candy', (select id from categories where code = 'SNK')),
  ('SNK-CHP', 'Chips', (select id from categories where code = 'SNK')),
  ('SNK-SNA', 'Snacks', (select id from categories where code = 'SNK')),
  ('SNK-ATT', 'Snacks in Attai', (select id from categories where code = 'SNK')),
  ('SNK-AIR', 'Air Cargo Snacks', (select id from categories where code = 'SNK')),
  ('SNK-PAK', 'Pakku', (select id from categories where code = 'SNK')),
  ('SNK-NUT', 'Nuts', (select id from categories where code = 'SNK')),
  ('SNK-JAR', 'Candy Jars', (select id from categories where code = 'SNK')),
  ('SNK-BIS', 'Biscuits', (select id from categories where code = 'SNK')),
  ('BEV-DRK', 'Soft Drinks & Juices', (select id from categories where code = 'BEV'))
on conflict (code) do nothing;

do $$
declare r record; v_n int; v_prefix text;
begin
  for r in select * from (values
    (1, 'GRO', 'GRO-GROC', 'Country Sugar(Packet) 500gm', '500gm', 1.70::numeric, 'PKT'),
    (2, 'GRO', 'GRO-GROC', 'Country Sugar(Jar) 400gm', '400gm', 1.90::numeric, 'PKT'),
    (3, 'GRO', 'GRO-GROC', 'Herbal Country sugar(Packet) 500gm', '500gm', 1.90::numeric, 'PKT'),
    (4, 'GRO', 'GRO-GROC', 'Herbal Country sugar(Jar) 400gm', '400gm', 1.90::numeric, 'PKT'),
    (5, 'GRO', 'GRO-GROC', 'Jaggery powder 500gm', '500gm', 1.50::numeric, 'PKT'),
    (6, 'GRO', 'GRO-GROC', 'Jaggery round 500gm', '500gm', 1.30::numeric, 'PKT'),
    (7, 'GRO', 'GRO-GROC', 'Jaggery cubes 500gm', '500gm', 1.40::numeric, 'PKT'),
    (8, 'GRO', 'GRO-GROC', 'Mix vathal 200gm', '200gm', 1.30::numeric, 'PKT'),
    (9, 'GRO', 'GRO-GROC', 'Ragi flour 500gm', '500gm', 1.30::numeric, 'PKT'),
    (10, 'GRO', 'GRO-GROC', 'Bajra flour 500gm', '500gm', 1.40::numeric, 'PKT'),
    (11, 'GRO', 'GRO-GROC', 'Rice flacks white medium 400gm', '400gm', 1.05::numeric, 'PKT'),
    (12, 'GRO', 'GRO-GROC', 'Rice flacks white thick 500gm', '500gm', 1.20::numeric, 'PKT'),
    (13, 'GRO', 'GRO-GROC', 'Rice flacks red medium 400gm', '400gm', 1.10::numeric, 'PKT'),
    (14, 'GRO', 'GRO-GROC', 'Rice flacks red thick 500gm', '500gm', 1.20::numeric, 'PKT'),
    (15, 'GRO', 'GRO-GROC', 'Curry vadagam(Thalippu vadagam) 100gm', '100gm', 1.30::numeric, 'PKT'),
    (16, 'GRO', 'GRO-GROC', 'Manathakkali 100gm', '100gm', 1.30::numeric, 'PKT'),
    (17, 'GRO', 'GRO-GROC', 'Coriander seeds 250gm', '250gm', 1.50::numeric, 'PKT'),
    (18, 'GRO', 'GRO-GROC', 'Fried gram dhall 500gm', '500gm', 1.70::numeric, 'PKT'),
    (19, 'GRO', 'GRO-GROC', 'Fried gram dhall 250gm', '250gm', 0.85::numeric, 'PKT'),
    (20, 'GRO', 'GRO-GROC', 'Sundavathal 100gm', '100gm', 0.95::numeric, 'PKT'),
    (21, 'GRO', 'GRO-GROC', 'Soya(small,medium&big) 200gm', '200gm', 1.05::numeric, 'PKT'),
    (22, 'GRO', 'GRO-GROC', 'Thuthukudi crystal salt 1kg', '1kg', 0.90::numeric, 'PKT'),
    (23, 'GRO', 'GRO-GROC', 'Tamarind 500gm', '500gm', 2.50::numeric, 'PKT'),
    (24, 'GRO', 'GRO-GROC', 'Sago 150gm', '150gm', 0.75::numeric, 'PKT'),
    (25, 'GRO', 'GRO-GROC', 'Sago 500gm', '500gm', 1.50::numeric, 'PKT'),
    (26, 'GRO', 'GRO-GROC', 'Puffed rice 200gm', '200gm', 0.80::numeric, 'PKT'),
    (27, 'GRO', 'GRO-GROC', 'Puffed rice Mix 250gm', '250gm', 1.70::numeric, 'PKT'),
    (28, 'GRO', 'GRO-GROC', 'Panang karuppatti 500gm', '500gm', 4.80::numeric, 'PKT'),
    (29, 'GRO', 'GRO-GROC', 'TATA Salt 1kg', '1kg', 0.60::numeric, 'PKT'),
    (30, 'GRO', 'GRO-GROC', 'TATA Salt 500gm', '500gm', 0.40::numeric, 'PKT'),
    (31, 'GRO', 'GRO-DAL', 'Cow peas 500gm', '500gm', 1.70::numeric, 'PKT'),
    (32, 'GRO', 'GRO-DAL', 'Green gram dal 500gm', '500gm', 1.60::numeric, 'PKT'),
    (33, 'GRO', 'GRO-DAL', 'Broad beans 500gm', '500gm', 1.60::numeric, 'PKT'),
    (34, 'GRO', 'GRO-DAL', 'Black chick beas 500gm', '500gm', 1.60::numeric, 'PKT'),
    (35, 'GRO', 'GRO-DAL', 'White chick beas 500gm', '500gm', 1.80::numeric, 'PKT'),
    (36, 'GRO', 'GRO-DAL', 'Channa Dhall 500gm', '500gm', 1.70::numeric, 'PKT'),
    (37, 'GRO', 'GRO-DAL', 'Toor Dhall 500gm', '500gm', 1.80::numeric, 'PKT'),
    (38, 'GRO', 'GRO-DAL', 'Moong Dhall 500gm', '500gm', 1.60::numeric, 'PKT'),
    (39, 'GRO', 'GRO-DAL', 'Urid Dhall Split 500gm', '500gm', 1.60::numeric, 'PKT'),
    (40, 'GRO', 'GRO-DAL', 'Red Beans 500gm', '500gm', 1.60::numeric, 'PKT'),
    (41, 'GRO', 'GRO-DAL', 'Pachcha Pattani 500gm', '500gm', 1.80::numeric, 'PKT'),
    (42, 'GRO', 'GRO-DAL', 'Raw Peanut 500gm', '500gm', 2.30::numeric, 'PKT'),
    (43, 'GRO', 'GRO-DAL', 'Rajma 500gm', '500gm', 1.90::numeric, 'PKT'),
    (44, 'GRO', 'GRO-DAL', 'Masoor Dhall 500gm', '500gm', 3.00::numeric, 'PKT'),
    (45, 'GRO', 'GRO-SPI', 'Dry chilli long 100gm', '100gm', 1.10::numeric, 'PKT'),
    (46, 'GRO', 'GRO-SPI', 'Dry chilli round 100gm', '100gm', 1.50::numeric, 'PKT'),
    (47, 'GRO', 'GRO-SPI', 'Kashmir red chilli 100gm', '100gm', 1.00::numeric, 'PKT'),
    (48, 'GRO', 'GRO-SPI', 'Curd chilli 100gm', '100gm', 0.90::numeric, 'PKT'),
    (49, 'GRO', 'GRO-SPI', 'Black mustard seeds 100gm', '100gm', 0.60::numeric, 'PKT'),
    (50, 'GRO', 'GRO-SPI', 'Fennel 100gm', '100gm', 0.40::numeric, 'PKT'),
    (51, 'GRO', 'GRO-SPI', 'Cumin seeds 100gm', '100gm', 0.60::numeric, 'PKT'),
    (52, 'GRO', 'GRO-SPI', 'Fenugreek seeds 100gm', '100gm', 0.60::numeric, 'PKT'),
    (53, 'GRO', 'GRO-SPI', 'Pepper seeds 100gm', '100gm', 1.80::numeric, 'PKT'),
    (54, 'GRO', 'GRO-SPI', 'Spices Mix 50gm', '50gm', 1.60::numeric, 'PKT'),
    (55, 'GRO', 'GRO-MIL', 'Double roasted rava 500gm', '500gm', 1.40::numeric, 'PKT'),
    (56, 'GRO', 'GRO-MIL', 'Broken wheat(Dalia)SR2 500gm', '500gm', 1.90::numeric, 'PKT'),
    (57, 'GRO', 'GRO-MIL', 'Samba rava (SR1) 500gm', '500gm', 1.90::numeric, 'PKT'),
    (58, 'GRO', 'GRO-MIL', 'Koda millet 500gm', '500gm', 1.70::numeric, 'PKT'),
    (59, 'GRO', 'GRO-MIL', 'Ragi seeds 500gm', '500gm', 1.20::numeric, 'PKT'),
    (60, 'GRO', 'GRO-MIL', 'Hors gram 500gm', '500gm', 1.70::numeric, 'PKT'),
    (61, 'GRO', 'GRO-MIL', 'Pearl millet 500gm', '500gm', 1.20::numeric, 'PKT'),
    (62, 'GRO', 'GRO-MIL', 'White Solam 500gm', '500gm', 1.60::numeric, 'PKT'),
    (63, 'GRO', 'GRO-OIL', 'Sesame oil (With shikakai FREE) 200ml', '200ml', 1.90::numeric, 'BTL'),
    (64, 'GRO', 'GRO-OIL', 'Cold pressed sesame oil (With Kaduku FREE) 1L', '1L', 8.60::numeric, 'BTL'),
    (65, 'GRO', 'GRO-OIL', 'Cold pressed peanut oil (With Venthaiyam FREE) 1L', '1L', 7.60::numeric, 'BTL'),
    (66, 'GRO', 'GRO-OIL', 'Cold pressed coconut oil (With Kaduku FREE) 1L', '1L', 8.50::numeric, 'BTL'),
    (67, 'GRO', 'GRO-OIL', 'Castor Oil 200ml', '200ml', 2.00::numeric, 'BTL'),
    (68, 'GRO', 'GRO-OIL', 'Mustor Oil 200ml', '200ml', 2.00::numeric, 'BTL'),
    (69, 'GRO', 'GRO-APP', 'Pai appalam 100gm', '100gm', 0.70::numeric, 'PKT'),
    (70, 'GRO', 'GRO-APP', 'Poo applam 100gm', '100gm', 0.70::numeric, 'PKT'),
    (71, 'GRO', 'GRO-APP', 'Round appalam 100gm', '100gm', 0.70::numeric, 'PKT'),
    (72, 'GRO', 'GRO-APP', 'Round appalam 80gm', '80gm', 0.60::numeric, 'PKT'),
    (73, 'GRO', 'GRO-APP', 'Red chilli sago vadagam 200gm', '200gm', 1.20::numeric, 'PKT'),
    (74, 'GRO', 'GRO-APP', 'Jeera sago vadagam 200gm', '200gm', 1.20::numeric, 'PKT'),
    (75, 'GRO', 'GRO-APP', 'Garlick sago vadagam 200gm', '200gm', 1.20::numeric, 'PKT'),
    (76, 'GRO', 'GRO-APP', 'Panipuri 200gm', '200gm', 1.40::numeric, 'PKT'),
    (77, 'GRO', 'GRO-APP', 'Rice vadagam 200gm', '200gm', 1.20::numeric, 'PKT'),
    (78, 'GRO', 'GRO-APP', 'Mix fryums 200gm', '200gm', 1.00::numeric, 'PKT'),
    (79, 'GRO', 'GRO-SEM', 'Anil Vermicelli 180gm', '180gm', 0.60::numeric, 'PKT'),
    (80, 'GRO', 'GRO-SEM', 'Anil ragi semiya 180gm', '180gm', 0.70::numeric, 'PKT'),
    (81, 'GRO', 'GRO-SEM', 'Anil Tamarind Vermicelli Semiya 180gm', '180gm', 0.80::numeric, 'PKT'),
    (82, 'GRO', 'GRO-SEM', 'Anil Lemon Vermicelli Semiya 180gm', '180gm', 0.80::numeric, 'PKT'),
    (83, 'GRO', 'GRO-RIC', 'Raw rice 1kg', '1kg', 2.60::numeric, 'PKT'),
    (84, 'GRO', 'GRO-RIC', 'Karuppu kavuni rice 1kg', '1kg', 5.00::numeric, 'PKT'),
    (85, 'GRO', 'GRO-RIC', 'Mappillai Samba Rice 1kg', '1kg', 2.30::numeric, 'PKT'),
    (86, 'GRO', 'GRO-RIC', 'Red Rice 1kg', '1kg', 1.90::numeric, 'PKT'),
    (87, 'GRO', 'GRO-RIC', 'Nattu Basmathi Rice 1kg', '1kg', 4.00::numeric, 'PKT'),
    (88, 'GRO', 'GRO-MAS', 'Daniya Powder 100gm', '100gm', 0.80::numeric, 'PKT'),
    (89, 'GRO', 'GRO-MAS', 'Mutton Masala 100gm', '100gm', 1.20::numeric, 'PKT'),
    (90, 'GRO', 'GRO-MAS', 'Sambar Powder 100gm', '100gm', 0.80::numeric, 'PKT'),
    (91, 'GRO', 'GRO-MAS', 'Chicken Masala 100gm', '100gm', 0.80::numeric, 'PKT'),
    (92, 'GRO', 'GRO-MAS', 'Turmeric Powder 100gm', '100gm', 0.80::numeric, 'PKT'),
    (93, 'GRO', 'GRO-MAS', 'Pepper Powder 100gm', '100gm', 2.30::numeric, 'PKT'),
    (94, 'GRO', 'GRO-MAS', 'Chicken 65 Masala 100gm', '100gm', 1.50::numeric, 'PKT'),
    (95, 'GRO', 'GRO-MAS', 'Garam Masala 100gm', '100gm', 1.50::numeric, 'PKT'),
    (96, 'GRO', 'GRO-MAS', 'Biriyani Masala 100gm', '100gm', 1.50::numeric, 'PKT'),
    (97, 'GRO', 'GRO-MAS', 'Kasmiri Chilli Powder 100gm', '100gm', 2.30::numeric, 'PKT'),
    (98, 'GRO', 'GRO-MAS', 'Fish Curry Masala 100gm', '100gm', 1.00::numeric, 'PKT'),
    (99, 'GRO', 'GRO-MAS', 'Fish Fry Masala 100gm', '100gm', 1.30::numeric, 'PKT'),
    (100, 'GRO', 'GRO-MAS', 'Egg curry masala 50gm', '50gm', 0.70::numeric, 'PKT'),
    (101, 'GRO', 'GRO-MAS', 'Idly Chilly Powder 100gm', '100gm', 0.80::numeric, 'PKT'),
    (102, 'GRO', 'GRO-MAS', 'Kulambu chilli powder 200gm', '200gm', 0.90::numeric, 'PKT'),
    (103, 'GRO', 'GRO-MAS', 'Aachi chilli powder 100gm', '100gm', 0.80::numeric, 'PKT'),
    (104, 'GRO', 'GRO-MAS', 'Kulambu Chilli Powder (2) 200gm', '200gm', 1.60::numeric, 'PKT'),
    (105, 'GRO', 'GRO-MAS', 'Sambar powde 50gm', '50gm', 0.50::numeric, 'PKT'),
    (106, 'GRO', 'GRO-MAS', 'Hotel Sambar powde 100gm', '100gm', 0.60::numeric, 'PKT'),
    (107, 'GRO', 'GRO-MAS', 'Coriander Powder 100gm', '100gm', 0.80::numeric, 'PKT'),
    (108, 'GRO', 'GRO-MAS', 'Pepper Powder 50gm', '50gm', 1.30::numeric, 'PKT'),
    (109, 'GRO', 'GRO-PIC', '77 Pickls small packet 1200pc', '1200pc', 37.00::numeric, 'PKT'),
    (110, 'GRO', 'GRO-PIC', 'Ruchi Pickle Lemon 300gm', '300gm', 1.80::numeric, 'PKT'),
    (111, 'GRO', 'GRO-PIC', 'Ruchi Pickle Mango 300gm', '300gm', 1.80::numeric, 'PKT'),
    (112, 'GRO', 'GRO-PIC', 'Ruchi Pickle Garlic 300gm', '300gm', 1.80::numeric, 'PKT'),
    (113, 'GRO', 'GRO-PIC', 'Ruchi Pickle Citron 300gm', '300gm', 1.80::numeric, 'PKT'),
    (114, 'GRO', 'GRO-WHS', 'Kathari Vathal 10kg', '10kg', 40.00::numeric, 'BAG'),
    (115, 'GRO', 'GRO-WHS', 'Vendi Vathal 10kg', '10kg', 40.00::numeric, 'BAG'),
    (116, 'GRO', 'GRO-WHS', 'Sundavathal 10kg', '10kg', 45.00::numeric, 'BAG'),
    (117, 'GRO', 'GRO-WHS', 'Maa Vathal 10kg', '10kg', 40.00::numeric, 'BAG'),
    (118, 'GRO', 'GRO-WHS', 'Curd Chilli 10kg', '10kg', 45.00::numeric, 'BAG'),
    (119, 'GRO', 'GRO-WHS', 'Mix fryums 10kg', '10kg', 40.00::numeric, 'BAG'),
    (120, 'GRO', 'GRO-WHS', 'Cowpeas 10kg', '10kg', 21.00::numeric, 'BAG'),
    (121, 'GRO', 'GRO-WHS', 'Black chick peas 10kg', '10kg', 18.00::numeric, 'BAG'),
    (122, 'GRO', 'GRO-WHS', 'White chick peas 10kg', '10kg', 20.00::numeric, 'BAG'),
    (123, 'GRO', 'GRO-WHS', 'Green Peas 10kg', '10kg', 20.00::numeric, 'BAG'),
    (124, 'GRO', 'GRO-WHS', 'Pacha Pattani 10kg', '10kg', 16.00::numeric, 'BAG'),
    (125, 'GRO', 'GRO-WHS', 'Moong Dhall 10kg', '10kg', 20.00::numeric, 'BAG'),
    (126, 'GRO', 'GRO-WHS', 'Toor Dhall 10kg', '10kg', 22.00::numeric, 'BAG'),
    (127, 'GRO', 'GRO-WHS', 'Masoor dhall 10kg', '10kg', 19.00::numeric, 'BAG'),
    (128, 'GRO', 'GRO-WHS', 'Soya 20kg', '20kg', 23.00::numeric, 'BAG'),
    (129, 'GRO', 'GRO-WHS', 'Mix Vathal 10kg', '10kg', 45.00::numeric, 'BAG'),
    (130, 'GRO', 'GRO-WHS', 'Pickles 1800pcs', '1ctn', 45.00::numeric, 'CTN'),
    (131, 'SNK', 'SNK-CAN', 'Peanut Candy Cubes 100gm', '100gm', 1.00::numeric, 'PKT'),
    (132, 'SNK', 'SNK-CAN', 'Peanut Candy Cubes 200gm', '200gm', 1.00::numeric, 'PKT'),
    (133, 'SNK', 'SNK-CAN', 'Peanut Candy Bar 200gm', '200gm', 1.00::numeric, 'PKT'),
    (134, 'SNK', 'SNK-CAN', 'Peanut Candy Ball 100gm', '100gm', 1.00::numeric, 'PKT'),
    (135, 'SNK', 'SNK-CAN', 'Coco Candy Cubes 100gm', '100gm', 1.00::numeric, 'PKT'),
    (136, 'SNK', 'SNK-CAN', 'Sesame Candy Ball 100gm', '100gm', 1.00::numeric, 'PKT'),
    (137, 'SNK', 'SNK-CHP', 'Kerala Nenthiram Chips 200gm', '200gm', 1.40::numeric, 'PKT'),
    (138, 'SNK', 'SNK-CHP', 'Potato chips 100gm', '100gm', 1.00::numeric, 'PKT'),
    (139, 'SNK', 'SNK-CHP', 'Tapioca chips Slice 200gm', '200gm', 1.90::numeric, 'PKT'),
    (140, 'SNK', 'SNK-CHP', 'Tapioca chips Stick 200gm', '200gm', 1.90::numeric, 'PKT'),
    (141, 'SNK', 'SNK-CHP', 'Bitter Gourd Chips 100gm', '100gm', 1.60::numeric, 'PKT'),
    (142, 'SNK', 'SNK-CHP', 'Lays ASCO 80gm', '80gm', 0.70::numeric, 'PKT'),
    (143, 'SNK', 'SNK-CHP', 'Lays MM 80gm', '80gm', 0.70::numeric, 'PKT'),
    (144, 'SNK', 'SNK-CHP', 'Lays STT 80gm', '80gm', 0.70::numeric, 'PKT'),
    (145, 'SNK', 'SNK-CHP', 'Lays H&S 80gm', '80gm', 0.70::numeric, 'PKT'),
    (146, 'SNK', 'SNK-CHP', 'Kurkure MM 78gm', '78gm', 0.70::numeric, 'PKT'),
    (147, 'SNK', 'SNK-CHP', 'Kurkure NT 78gm', '78gm', 0.70::numeric, 'PKT'),
    (148, 'SNK', 'SNK-CHP', 'Kurkure Green 78gm', '78gm', 0.70::numeric, 'PKT'),
    (149, 'SNK', 'SNK-CHP', 'Kurkure Puffcorn 52gm', '52gm', 0.70::numeric, 'PKT'),
    (150, 'SNK', 'SNK-SNA', 'Fried Peanut 200gm', '200gm', 1.80::numeric, 'PKT'),
    (151, 'SNK', 'SNK-SNA', 'Marapparai Murukku 200gm', '200gm', 1.70::numeric, 'PKT'),
    (152, 'SNK', 'SNK-SNA', 'Achu Murukku 250gm', '250gm', 2.00::numeric, 'PKT'),
    (153, 'SNK', 'SNK-SNA', 'White Murukku 200gm', '200gm', 1.70::numeric, 'PKT'),
    (154, 'SNK', 'SNK-SNA', 'Chilli Murukku 200gm', '200gm', 1.70::numeric, 'PKT'),
    (155, 'SNK', 'SNK-SNA', 'Red ribbon Seeval 200gm', '200gm', 1.70::numeric, 'PKT'),
    (156, 'SNK', 'SNK-SNA', 'Kaisuthal Murukku 200gm', '200gm', 1.70::numeric, 'PKT'),
    (157, 'SNK', 'SNK-SNA', 'Kuzhal Murukku 200gm', '200gm', 1.70::numeric, 'PKT'),
    (158, 'SNK', 'SNK-SNA', 'Buttor Murukku 200gm', '200gm', 1.70::numeric, 'PKT'),
    (159, 'SNK', 'SNK-SNA', 'Red Sevu 200gm', '200gm', 1.70::numeric, 'PKT'),
    (160, 'SNK', 'SNK-SNA', 'Sweet Sevu 200gm', '200gm', 1.70::numeric, 'PKT'),
    (161, 'SNK', 'SNK-SNA', 'Masala Kadalai 200gm', '200gm', 1.70::numeric, 'PKT'),
    (162, 'SNK', 'SNK-SNA', 'Nei Kadalai 200gm', '200gm', 1.70::numeric, 'PKT'),
    (163, 'SNK', 'SNK-SNA', 'Garlic Mixture 200gm', '200gm', 1.70::numeric, 'PKT'),
    (164, 'SNK', 'SNK-SNA', 'Special Mixture 200gm', '200gm', 1.70::numeric, 'PKT'),
    (165, 'SNK', 'SNK-SNA', 'Green Pattani 200gm', '200gm', 1.70::numeric, 'PKT'),
    (166, 'SNK', 'SNK-SNA', 'Corn Mixture 200gm', '200gm', 1.70::numeric, 'PKT'),
    (167, 'SNK', 'SNK-SNA', 'Bombay Mixture 200gm', '200gm', 1.70::numeric, 'PKT'),
    (168, 'SNK', 'SNK-SNA', 'Pasipayaru 200gm', '200gm', 1.70::numeric, 'PKT'),
    (169, 'SNK', 'SNK-SNA', 'Ring Seeval 200gm', '200gm', 1.70::numeric, 'PKT'),
    (170, 'SNK', 'SNK-SNA', 'Kaaraboondi 200gm', '200gm', 1.70::numeric, 'PKT'),
    (171, 'SNK', 'SNK-SNA', 'Osmania/Pinapple/Coconut/Peanut Biscuit 200gm', '200gm', 2.00::numeric, 'PKT'),
    (172, 'SNK', 'SNK-SNA', 'Fried Peanut 100gm', '100gm', 1.80::numeric, 'PKT'),
    (173, 'SNK', 'SNK-SNA', 'Salt Kadalai 100gm', '100gm', 1.70::numeric, 'PKT'),
    (174, 'SNK', 'SNK-SNA', 'Pattani 100gm', '100gm', 1.70::numeric, 'PKT'),
    (175, 'SNK', 'SNK-ATT', 'Special Mixture (Attai) 80gm', '80gm', 0.70::numeric, 'PKT'),
    (176, 'SNK', 'SNK-ATT', 'Garlic Mixture (Attai) 80gm', '80gm', 0.70::numeric, 'PKT'),
    (177, 'SNK', 'SNK-ATT', 'Green Pattani (Attai) 80gm', '80gm', 0.70::numeric, 'PKT'),
    (178, 'SNK', 'SNK-ATT', 'Nei Kadalai (Attai) 80gm', '80gm', 0.70::numeric, 'PKT'),
    (179, 'SNK', 'SNK-ATT', 'Pasipayaru (Attai) 80gm', '80gm', 0.70::numeric, 'PKT'),
    (180, 'SNK', 'SNK-ATT', 'Masala Kadalai (Attai) 80gm', '80gm', 0.70::numeric, 'PKT'),
    (181, 'SNK', 'SNK-ATT', 'Kaaraboondi (Attai) 80gm', '80gm', 0.70::numeric, 'PKT'),
    (182, 'SNK', 'SNK-ATT', 'Tapioca chips Stick (Attai) 80gm', '80gm', 0.70::numeric, 'PKT'),
    (183, 'SNK', 'SNK-ATT', 'Navathaniyam (Attai) 80gm', '80gm', 0.70::numeric, 'PKT'),
    (184, 'SNK', 'SNK-AIR', 'Honey Ball 150gm', '150gm', 1.30::numeric, 'PKT'),
    (185, 'SNK', 'SNK-AIR', 'Milk Khova 100gm', '100gm', 1.70::numeric, 'PKT'),
    (186, 'SNK', 'SNK-AIR', 'Seedai Sweet/Karam/Salt 100gm', '100gm', 1.00::numeric, 'PKT'),
    (187, 'SNK', 'SNK-AIR', 'Seedai Sweet/Karam/Salt 200gm', '200gm', 1.70::numeric, 'PKT'),
    (188, 'SNK', 'SNK-AIR', 'Ginger Candy 150gm', '150gm', 1.70::numeric, 'PKT'),
    (189, 'SNK', 'SNK-AIR', 'Coconut Burfi 150gm', '150gm', 2.00::numeric, 'PKT'),
    (190, 'SNK', 'SNK-AIR', 'Coconut Cake 150gm', '150gm', 2.00::numeric, 'PKT'),
    (191, 'SNK', 'SNK-AIR', 'Pori Urundai 100gm', '100gm', 1.40::numeric, 'PKT'),
    (192, 'SNK', 'SNK-AIR', 'Masala Pori 100gm', '100gm', 0.80::numeric, 'PKT'),
    (193, 'SNK', 'SNK-AIR', 'Viral appalam 100gm', '100gm', 0.80::numeric, 'PKT'),
    (194, 'SNK', 'SNK-AIR', 'Onion Ring Appalam 100gm', '100gm', 0.80::numeric, 'PKT'),
    (195, 'SNK', 'SNK-AIR', 'Wheel Chips 100gm', '100gm', 0.80::numeric, 'PKT'),
    (196, 'SNK', 'SNK-PAK', 'Nizzam Pakku 1Rs', '', 6.50::numeric, 'PKT'),
    (197, 'SNK', 'SNK-PAK', 'Nizzam Pakku 2Rs', '', 6.00::numeric, 'PKT'),
    (198, 'SNK', 'SNK-PAK', 'Pass Pass', '', 6.00::numeric, 'PKT'),
    (199, 'SNK', 'SNK-PAK', 'Cardamom Seed Mouth Freshner', '', 7.00::numeric, 'PKT'),
    (200, 'SNK', 'SNK-NUT', 'Almond 100gm', '100gm', 1.80::numeric, 'PKT'),
    (201, 'SNK', 'SNK-NUT', 'Pista 100gm', '100gm', 2.50::numeric, 'PKT'),
    (202, 'SNK', 'SNK-NUT', 'Cashew 100gm', '100gm', 1.90::numeric, 'PKT'),
    (203, 'SNK', 'SNK-NUT', 'Walnut 100gm', '100gm', 1.90::numeric, 'PKT'),
    (204, 'SNK', 'SNK-NUT', 'Golden Raisin 100gm', '100gm', 1.00::numeric, 'PKT'),
    (205, 'SNK', 'SNK-NUT', 'Black Raisin 100gm', '100gm', 1.00::numeric, 'PKT'),
    (206, 'SNK', 'SNK-JAR', 'Kopiko Jar', '1Jar', 10.00::numeric, 'JAR'),
    (207, 'SNK', 'SNK-JAR', 'Alpenlepe Jar', '1Jar', 10.00::numeric, 'JAR'),
    (208, 'SNK', 'SNK-JAR', 'Montos Jar', '1Jar', 10.00::numeric, 'JAR'),
    (209, 'SNK', 'SNK-JAR', 'Polo', '1Jar', 12.00::numeric, 'JAR'),
    (210, 'SNK', 'SNK-JAR', 'Vicks Jar', '1Jar', 12.00::numeric, 'JAR'),
    (211, 'SNK', 'SNK-JAR', 'Halls Jar', '1Jar', 12.00::numeric, 'JAR'),
    (212, 'SNK', 'SNK-JAR', 'Tamarind candy Jar', '1Jar', 10.00::numeric, 'JAR'),
    (213, 'SNK', 'SNK-JAR', 'Guava candy Jar', '1Jar', 8.00::numeric, 'JAR'),
    (214, 'SNK', 'SNK-JAR', 'Mentos Roll', '1Jar', 12.00::numeric, 'JAR'),
    (215, 'SNK', 'SNK-JAR', 'Kitkat 2fin', '1Jar', 14.00::numeric, 'JAR'),
    (216, 'SNK', 'SNK-JAR', 'Diary Milk big', '1Jar', 14.00::numeric, 'JAR'),
    (217, 'SNK', 'SNK-JAR', 'Milky bar oreo', '1Jar', 20.00::numeric, 'JAR'),
    (218, 'SNK', 'SNK-JAR', '5Star Mini', '1Jar', 14.00::numeric, 'JAR'),
    (219, 'SNK', 'SNK-JAR', '5 Star Big', '1Jar', 14.00::numeric, 'JAR'),
    (220, 'SNK', 'SNK-JAR', 'Munch', '1Jar', 14.00::numeric, 'JAR'),
    (221, 'SNK', 'SNK-BIS', 'Milk Bikis Biscuits regular 87+13.4gm', '', 0.50::numeric, 'PKT'),
    (222, 'SNK', 'SNK-BIS', 'Milk bikis Big', '', 0.80::numeric, 'PKT'),
    (223, 'SNK', 'SNK-BIS', 'Good day Chese/Pista/Badam', '', 0.50::numeric, 'PKT'),
    (224, 'SNK', 'SNK-BIS', 'Good day Pista', '', 0.60::numeric, 'PKT'),
    (225, 'SNK', 'SNK-BIS', '50-50 Mini', '', 0.50::numeric, 'PKT'),
    (226, 'SNK', 'SNK-BIS', '50-50 Big', '', 0.80::numeric, 'PKT'),
    (227, 'SNK', 'SNK-BIS', 'Marie Biscuits 73g', '', 0.50::numeric, 'PKT'),
    (228, 'SNK', 'SNK-BIS', 'Bourbon biscuit 60gm', '', 0.50::numeric, 'PKT'),
    (229, 'SNK', 'SNK-BIS', 'Croissant bread', '', 0.50::numeric, 'PKT'),
    (230, 'SNK', 'SNK-BIS', 'Coconut Biscuts', '', 2.20::numeric, 'PKT'),
    (231, 'SNK', 'SNK-BIS', 'Pineapple Biscuits', '', 2.20::numeric, 'PKT'),
    (232, 'SNK', 'SNK-BIS', 'Peanut Biscuits', '', 2.20::numeric, 'PKT'),
    (233, 'SNK', 'SNK-BIS', 'Ooty varkey', '', 0.80::numeric, 'PKT'),
    (234, 'BEV', 'BEV-DRK', 'Bovonto with BCRS 300ml', '300ml', 0.60::numeric, 'BTL'),
    (235, 'BEV', 'BEV-DRK', 'Bovonto with BCRS 500ml', '500ml', 1.00::numeric, 'BTL'),
    (236, 'BEV', 'BEV-DRK', 'Bovonto with BCRS 1.5L', '1.5L', 1.80::numeric, 'BTL'),
    (237, 'BEV', 'BEV-DRK', 'Vibro Soda with BCRS 500ml', '500ml', 1.10::numeric, 'BTL'),
    (238, 'BEV', 'BEV-DRK', 'Club soda with BCRS 300ml', '300ml', 0.70::numeric, 'BTL'),
    (239, 'BEV', 'BEV-DRK', 'Club soda with BCRS 750ml', '750ml', 1.10::numeric, 'BTL'),
    (240, 'BEV', 'BEV-DRK', 'Limca with BCRS 400ml', '400ml', 0.70::numeric, 'BTL'),
    (241, 'BEV', 'BEV-DRK', 'Limca with BCRS 750ml', '750ml', 1.10::numeric, 'BTL'),
    (242, 'BEV', 'BEV-DRK', 'Thumsup with BCRS 250ml', '250ml', 0.70::numeric, 'BTL'),
    (243, 'BEV', 'BEV-DRK', 'Thumsup with BCRS 750ml', '750ml', 1.10::numeric, 'BTL'),
    (244, 'BEV', 'BEV-DRK', 'Maaza with BRS 600ml', '600ml', 1.10::numeric, 'BTL'),
    (245, 'BEV', 'BEV-DRK', 'Maaza with BCRS 1.2L', '1.2L', 1.80::numeric, 'BTL'),
    (246, 'BEV', 'BEV-DRK', 'Frooti with BCRS 600ml', '600ml', 1.10::numeric, 'BTL'),
    (247, 'BEV', 'BEV-DRK', 'Frooti with BCRS 1.2L', '1.2L', 1.80::numeric, 'BTL'),
    (248, 'BEV', 'BEV-DRK', 'Badam Milk with BCRS 170ml', '170ml', 1.00::numeric, 'BTL'),
    (249, 'BEV', 'BEV-DRK', 'Rose Milk with BCRS 170ml', '170ml', 1.00::numeric, 'BTL'),
    (250, 'BEV', 'BEV-DRK', 'Vanila Milk with BCRS 170ml', '170ml', 1.00::numeric, 'BTL'),
    (251, 'BEV', 'BEV-DRK', 'Pista Milk with BCRS 170ml', '170ml', 1.00::numeric, 'BTL'),
    (252, 'BEV', 'BEV-DRK', 'Coffee shot milk with BCRS 170ml', '170ml', 1.00::numeric, 'BTL'),
    (253, 'BEV', 'BEV-DRK', 'Jigarthanda Milk with BCRS 170ml', '170ml', 1.10::numeric, 'BTL'),
    (254, 'BEV', 'BEV-DRK', 'Badam Milk Bottle with BCRS 200ml', '200ml', 1.10::numeric, 'BTL'),
    (255, 'BEV', 'BEV-DRK', 'Paper Boat Guava 1.2ml with BCRS', '1.2L', 1.80::numeric, 'BTL'),
    (256, 'BEV', 'BEV-DRK', 'Pomegranate Juice 600ml with BCRS', '600ml', 1.10::numeric, 'BTL'),
    (257, 'BEV', 'BEV-DRK', 'Pomagranet Juice 1.2l with BCRS', '1.2L', 1.80::numeric, 'BTL'),
    (258, 'BEV', 'BEV-DRK', 'Guava Juicier Drink 600ml with BCRS', '600ml', 1.10::numeric, 'BTL'),
    (259, 'BEV', 'BEV-DRK', 'Mix fruit 600ml with BCRS', '600ml', 1.10::numeric, 'BTL'),
    (260, 'BEV', 'BEV-DRK', 'Coconut water1.2ml with BCRS', '1.2L', 1.80::numeric, 'BTL'),
    (261, 'BEV', 'BEV-DRK', 'Paper boat lychee juice 600ml with BCRS', '600ml', 1.10::numeric, 'BTL')
  ) as x(seq, main, sub, name, size, price, uom) order by seq loop
    continue when exists (select 1 from products where lower(trim(name)) = lower(r.name));
    v_prefix := r.main || '-';
    select coalesce(max(substring(code from '^' || v_prefix || '([0-9]+)$')::int), 0) + 1 into v_n from products where code ~ ('^' || v_prefix || '[0-9]+$');
    insert into products (code, name, description, category_id, uom_id, sell_price, taxable, track_stock)
    values (v_prefix || lpad(v_n::text, 4, '0'), r.name, nullif('Size: ' || r.size, 'Size: '),
            (select id from categories where code = r.sub), (select id from uoms where code = r.uom), r.price, true, true);
  end loop;
end $$;

notify pgrst, 'reload schema';

-- =====================================================================
-- amoka.retail ERP & POS  |  37 - Who created each customer
--   Customers are shared by all salesmen; record the user who created the customer
--   (shown in the salesman app and in the Customers report). Run once in Supabase SQL Editor.
-- =====================================================================

-- no foreign key on purpose: keeps customer -> profiles (salesman) joins unambiguous
alter table customers add column if not exists created_by uuid default auth.uid();
alter table customers add column if not exists created_by_name text;

create or replace function trg_customer_created_by() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_by := coalesce(new.created_by, auth.uid());
  if new.created_by is not null and new.created_by_name is null then
    select coalesce(nullif(full_name, ''), username) into new.created_by_name from profiles where id = new.created_by;
  end if;
  return new;
end $$;
drop trigger if exists customers_created_by on customers;
create trigger customers_created_by before insert on customers for each row execute function trg_customer_created_by();
revoke execute on function trg_customer_created_by() from public, anon, authenticated;

-- existing customers: the salesman app saved the creating salesman as the customer's salesman
update customers c
   set created_by = c.salesman_id,
       created_by_name = (select coalesce(nullif(p.full_name, ''), p.username) from profiles p where p.id = c.salesman_id)
 where c.created_by is null and c.salesman_id is not null;

notify pgrst, 'reload schema';

-- =====================================================================
-- amoka.retail ERP & POS  |  38 - Add / Edit / Delete permissions for invoices, receipts and customers
--   Admin decides per role (User Roles & Permissions):
--     sales_invoice  = add invoice        sales_invoice_edit  = edit invoice     sales_invoice_delete = delete (void) invoice
--     receipts       = add receipt        receipts_edit       = edit receipt     receipts_delete      = delete (void) receipt
--     customers      = add customer       customers_edit      = edit customer    customers_delete     = delete customer
--   Defaults: edit invoice / receipt and delete customer = ADMIN only; delete invoice / receipt = the roles that had
--   "Void documents"; edit customer = the roles that had "Customers" except salesman and cashier.
--   Salesmen can add, but cannot edit or delete, until Admin ticks it.
-- Run once in Supabase SQL Editor.
-- =====================================================================

insert into role_permissions (area, role) values ('sales_invoice_edit', 'ADMIN'), ('receipts_edit', 'ADMIN'), ('customers_delete', 'ADMIN')
on conflict do nothing;
insert into role_permissions (area, role) select 'sales_invoice_delete', role from role_permissions where area = 'void_docs' on conflict do nothing;
insert into role_permissions (area, role) select 'receipts_delete', role from role_permissions where area = 'void_docs' on conflict do nothing;
insert into role_permissions (area, role) select 'customers_edit', role from role_permissions where area = 'customers' and role not in ('SALESMAN','CASHIER')
on conflict do nothing;
insert into role_permissions (area, role) values ('customers_edit', 'ADMIN') on conflict do nothing;

-- ---------------------------------------------------------------- customers
drop policy if exists "update_perm" on customers;
create policy "update_perm" on customers for update to authenticated using (can('customers_edit')) with check (can('customers_edit'));

/** Delete a customer that has no documents; otherwise ask to set it inactive. */
create or replace function delete_customer(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  perform assert_can('customers_delete');
  select name into v_name from customers where id = p_id;
  if v_name is null then raise exception 'Customer not found'; end if;
  if exists (select 1 from sales_docs where customer_id = p_id) or exists (select 1 from receipts where customer_id = p_id) then
    raise exception '% has invoices / receipts and cannot be deleted. Untick "Active" to hide it instead.', v_name;
  end if;
  begin
    delete from customer_prices where customer_id = p_id;
    delete from customers where id = p_id;
  exception when foreign_key_violation then
    raise exception '% is used in other records and cannot be deleted. Untick "Active" to hide it instead.', v_name;
  end;
end $$;

-- ---------------------------------------------------------------- invoices: edit
/**
 * Quotes / orders: as before (open ones, by their area). Invoices: needs "sales_invoice_edit".
 * An invoice can be edited while it has no payments, returns or linked documents; stock is moved back for the old
 * lines and out again for the new ones.
 */
create or replace function update_sales_doc(p_id bigint, p jsonb) returns sales_docs
language plpgsql security definer set search_path = public as $$
declare v_doc sales_docs%rowtype; v_calc jsonb; v_comp companies%rowtype; l record; v_children text;
begin
  select * into v_doc from sales_docs where id = p_id for update;
  if not found then raise exception 'Document not found'; end if;
  if v_doc.type = 'INVOICE' then
    perform assert_can('sales_invoice_edit');
    if v_doc.status = 'VOID' then raise exception 'This invoice is void'; end if;
    if v_doc.paid > 0 or v_doc.credited > 0 then
      raise exception 'This invoice has payments or returns. Delete (void) those first, then edit the invoice.';
    end if;
    select string_agg(doc_no, ', ') into v_children from sales_docs where source_id = p_id and status <> 'VOID';
    if v_children is not null then raise exception 'Linked documents exist: %', v_children; end if;
    if v_doc.linked_purchase_id is not null then
      raise exception 'This is a group-company container invoice. Delete (void) it and invoice the container again.';
    end if;
    if v_doc.company_id is not null and sg_period_locked(v_doc.company_id, (v_doc.doc_date at time zone 'Asia/Singapore')::date) then
      raise exception 'The GST quarter of this invoice is locked (F5 filed).';
    end if;
  else
    perform assert_can(sales_area(v_doc.type));
    if v_doc.type not in ('QUOTE','ORDER') or v_doc.status <> 'OPEN' then
      raise exception 'Only open quotes, open orders and invoices can be edited';
    end if;
    if app_role() = 'SALESMAN' and v_doc.user_id <> auth.uid() then raise exception 'Not your document'; end if;
  end if;

  select c.* into v_comp from companies c where c.id = v_doc.company_id;
  if v_comp.id is null or v_comp.is_default then
    v_calc := calc_doc(p->'lines', (p->>'discount')::numeric, (select tax_inclusive from settings where id = 1));
  else
    v_calc := calc_doc(p->'lines', (p->>'discount')::numeric, v_comp.tax_inclusive, case when v_comp.gst_registered then v_comp.tax_rate else 0 end);
  end if;

  if v_doc.type = 'INVOICE' then     -- old lines back into stock
    for l in select product_id, qty from sales_lines where doc_id = p_id loop
      perform move_stock(l.product_id, v_doc.location_id, l.qty, 'SALE_EDIT', v_doc.doc_no, 'Invoice edited - old line');
    end loop;
  end if;

  delete from sales_lines where doc_id = p_id;
  insert into sales_lines (doc_id, line_no, product_id, description, qty, price, discount, tax_rate, line_total, cost)
  select p_id, x.line_no, x.product_id, x.description, x.qty, x.price, x.discount, x.tax_rate, x.line_total, x.cost
  from jsonb_to_recordset(v_calc->'lines') as x(line_no int, product_id bigint, description text, qty numeric,
       price numeric, discount numeric, tax_rate numeric, line_total numeric, cost numeric);

  if v_doc.type = 'INVOICE' then     -- new lines out of stock
    for l in select product_id, qty from sales_lines where doc_id = p_id loop
      perform move_stock(l.product_id, v_doc.location_id, -l.qty, 'SALE_EDIT', v_doc.doc_no, 'Invoice edited - new line');
    end loop;
  end if;

  update sales_docs set
    customer_id = coalesce((p->>'customer_id')::bigint, customer_id),
    doc_date = coalesce((p->>'doc_date')::timestamptz, doc_date),
    due_date = case when p ? 'due_date' then (p->>'due_date')::date else due_date end,
    ref_no = p->>'ref_no', notes = p->>'notes',
    subtotal = (v_calc->>'subtotal')::numeric, discount = (v_calc->>'discount')::numeric,
    tax = (v_calc->>'tax')::numeric, total = (v_calc->>'total')::numeric, updated_at = now()
  where id = p_id returning * into v_doc;
  return v_doc;
end $$;

-- ---------------------------------------------------------------- invoices: delete (void)
create or replace function void_sales_doc(p_id bigint, p_reason text default null) returns sales_docs
language plpgsql security definer set search_path = public as $$
declare v_doc sales_docs%rowtype; v_src sales_docs%rowtype; v_children text; v_sign int; l record; a record; v_has_alloc boolean;
begin
  select * into v_doc from sales_docs where id = p_id for update;
  if not found then raise exception 'Document not found'; end if;
  perform assert_can(case when v_doc.type = 'INVOICE' then 'sales_invoice_delete' else 'void_docs' end);
  if v_doc.status = 'VOID' then raise exception 'Already void'; end if;
  select string_agg(doc_no, ', ') into v_children from sales_docs where source_id = p_id and status <> 'VOID';
  if v_children is not null then raise exception 'Void the linked documents first: %', v_children; end if;
  if v_doc.type = 'INVOICE' and (v_doc.paid > 0 or v_doc.credited > 0) then
    raise exception 'This invoice has payments or returns. Void those first.';
  end if;

  -- Stock: invoices put stock back; returns take it out again (unless it was written off).
  v_sign := case when v_doc.type = 'INVOICE' then 1
                 when v_doc.type = 'RETURN' and v_doc.restock then -1
                 else 0 end;
  if v_sign <> 0 then
    for l in select product_id, qty from sales_lines where doc_id = p_id loop
      perform move_stock(l.product_id, v_doc.location_id, v_sign * l.qty, 'VOID', v_doc.doc_no, p_reason);
    end loop;
  end if;

  v_has_alloc := exists (select 1 from return_allocations where return_id = p_id);
  if v_has_alloc then
    for a in select doc_id, amount from return_allocations where return_id = p_id loop
      update sales_docs set credited = greatest(credited - a.amount, 0), updated_at = now() where id = a.doc_id;
    end loop;
    delete from return_allocations where return_id = p_id;
  end if;

  if v_doc.source_id is not null then
    select * into v_src from sales_docs where id = v_doc.source_id for update;
    if v_src.status = 'CONVERTED' then update sales_docs set status = 'OPEN' where id = v_src.id; end if;
    if v_doc.type = 'RETURN' and v_src.type = 'INVOICE' and not v_has_alloc then
      update sales_docs set credited = greatest(credited - v_doc.total, 0) where id = v_src.id;
    end if;
  end if;

  update sales_docs set status = 'VOID', void_reason = p_reason, updated_at = now() where id = p_id returning * into v_doc;
  return v_doc;
end $$;

-- ---------------------------------------------------------------- receipts: edit / delete
/** p: {receipt_date?, paymode_id, bank_id?, amount, reference?, cheque_no?, cheque_date?, notes?, allocations:[{doc_id, amount}]} */
create or replace function update_receipt(p_id bigint, p jsonb) returns receipts
language plpgsql security definer set search_path = public as $$
declare v_r receipts%rowtype; a record; x jsonb; v_inv sales_docs%rowtype; v_amount numeric := round((p->>'amount')::numeric, 2); v_alloc numeric;
begin
  perform assert_can('receipts_edit');
  select * into v_r from receipts where id = p_id for update;
  if not found then raise exception 'Receipt not found'; end if;
  if v_r.status <> 'ACTIVE' then raise exception 'This receipt is void'; end if;
  if coalesce(v_amount, 0) <= 0 then raise exception 'Amount must be more than 0'; end if;
  if v_r.company_id is not null and (sg_period_locked(v_r.company_id, (v_r.receipt_date at time zone 'Asia/Singapore')::date)
     or sg_period_locked(v_r.company_id, (coalesce((p->>'receipt_date')::timestamptz, v_r.receipt_date) at time zone 'Asia/Singapore')::date)) then
    raise exception 'The GST quarter of this receipt is locked (F5 filed).';
  end if;
  select coalesce(sum((y->>'amount')::numeric), 0) into v_alloc from jsonb_array_elements(coalesce(p->'allocations','[]')) y;
  if v_alloc - v_amount > 0.004 then raise exception 'Allocated amount is more than the receipt amount'; end if;

  -- undo the old allocations
  for a in select doc_id, amount from receipt_allocations where receipt_id = p_id loop
    update sales_docs set paid = greatest(paid - a.amount, 0), updated_at = now() where id = a.doc_id;
  end loop;
  delete from receipt_allocations where receipt_id = p_id;

  -- apply the new ones
  for x in select * from jsonb_array_elements(coalesce(p->'allocations','[]')) loop
    continue when coalesce((x->>'amount')::numeric, 0) <= 0;
    select * into v_inv from sales_docs where id = (x->>'doc_id')::bigint for update;
    if not found or v_inv.type <> 'INVOICE' or v_inv.status = 'VOID' then raise exception 'Can only allocate to active invoices'; end if;
    if v_inv.customer_id is distinct from v_r.customer_id then raise exception '% belongs to another customer', v_inv.doc_no; end if;
    if (x->>'amount')::numeric - (v_inv.total - v_inv.paid - v_inv.credited) > 0.004 then
      raise exception '% outstanding is only %', v_inv.doc_no, v_inv.total - v_inv.paid - v_inv.credited;
    end if;
    update sales_docs set paid = paid + round((x->>'amount')::numeric, 2), updated_at = now() where id = v_inv.id;
    insert into receipt_allocations (receipt_id, doc_id, amount) values (p_id, v_inv.id, round((x->>'amount')::numeric, 2));
  end loop;

  update receipts set
    receipt_date = coalesce((p->>'receipt_date')::timestamptz, receipt_date),
    paymode_id = coalesce((p->>'paymode_id')::bigint, paymode_id),
    bank_id = (p->>'bank_id')::bigint,
    amount = v_amount,
    reference = p->>'reference', cheque_no = p->>'cheque_no', cheque_date = (p->>'cheque_date')::date, notes = p->>'notes'
  where id = p_id returning * into v_r;
  return v_r;
end $$;

create or replace function void_receipt(p_id bigint) returns receipts
language plpgsql security definer set search_path = public as $$
declare v_r receipts%rowtype; a record;
begin
  perform assert_can('receipts_delete');
  select * into v_r from receipts where id = p_id for update;
  if not found then raise exception 'Receipt not found'; end if;
  if v_r.status = 'VOID' then raise exception 'Already void'; end if;
  for a in select doc_id, amount from receipt_allocations where receipt_id = p_id loop
    update sales_docs set paid = greatest(paid - a.amount, 0), updated_at = now() where id = a.doc_id;
  end loop;
  update receipts set status = 'VOID' where id = p_id returning * into v_r;
  return v_r;
end $$;

revoke execute on function delete_customer(bigint) from public, anon;
revoke execute on function update_receipt(bigint, jsonb) from public, anon;
grant execute on function delete_customer(bigint) to authenticated;
grant execute on function update_receipt(bigint, jsonb) to authenticated;
grant execute on function update_sales_doc(bigint, jsonb) to authenticated;
grant execute on function void_sales_doc(bigint, text) to authenticated;
grant execute on function void_receipt(bigint) to authenticated;

notify pgrst, 'reload schema';

-- =====================================================================
-- amoka.retail ERP & POS  |  39 - Customer-wise price: remember the last price per customer
--   Every saved sales order / invoice (salesman app, web, POS with a customer) stores the unit price of each
--   product in the customer's price list (customer_prices). The next order / invoice for that customer
--   starts with that price; it can still be changed on the line, and the new price is remembered again.
--   Free lines (price 0) and void documents are ignored.
-- Run once in Supabase SQL Editor.
-- =====================================================================

create or replace function trg_remember_customer_price() returns trigger
language plpgsql security definer set search_path = public as $$
declare d sales_docs%rowtype;
begin
  if coalesce(new.price, 0) <= 0 or new.product_id is null then return new; end if;
  select * into d from sales_docs where id = new.doc_id;
  if d.customer_id is null or d.status = 'VOID' or d.type not in ('ORDER','INVOICE') then return new; end if;
  insert into customer_prices (customer_id, product_id, price)
  values (d.customer_id, new.product_id, round(new.price, 2))
  on conflict (customer_id, product_id) do update set price = excluded.price;
  return new;
end $$;
drop trigger if exists sales_lines_remember_price on sales_lines;
create trigger sales_lines_remember_price after insert on sales_lines for each row execute function trg_remember_customer_price();
revoke execute on function trg_remember_customer_price() from public, anon, authenticated;

-- start from what has already been sold: the latest invoice / order price per customer and product
insert into customer_prices (customer_id, product_id, price)
select distinct on (d.customer_id, l.product_id) d.customer_id, l.product_id, round(l.price, 2)
  from sales_lines l join sales_docs d on d.id = l.doc_id
 where d.customer_id is not null and d.status <> 'VOID' and d.type in ('ORDER','INVOICE') and l.price > 0 and l.product_id is not null
 order by d.customer_id, l.product_id, d.doc_date desc, d.id desc
on conflict (customer_id, product_id) do nothing;   -- prices already set in Customer Price are kept

notify pgrst, 'reload schema';

-- =====================================================================
-- amoka.retail ERP & POS  |  40 - Product photos (generic, free-licence) for unbranded products
--   104 products get a photo of the product type (Wikimedia Commons, credits in
--   apps/web/public/products/CREDITS.md). Only products WITHOUT a photo are filled - photos you added are kept.
--   Branded packs are not included: add your own photos in Master -> Products.
-- Run once in Supabase SQL Editor.
-- =====================================================================

update products p set image_url = x.url
  from (values
  ('Jaggery powder 500gm', 'https://amoka-retail.vercel.app/products/jaggery-powder.jpg'),
  ('Jaggery round 500gm', 'https://amoka-retail.vercel.app/products/jaggery.jpg'),
  ('Jaggery cubes 500gm', 'https://amoka-retail.vercel.app/products/jaggery-cubes.jpg'),
  ('Panang karuppatti 500gm', 'https://amoka-retail.vercel.app/products/palm-jaggery.jpg'),
  ('Ragi flour 500gm', 'https://amoka-retail.vercel.app/products/ragi-flour.jpg'),
  ('Rice flacks white medium 400gm', 'https://amoka-retail.vercel.app/products/flattened-rice.jpg'),
  ('Rice flacks white thick 500gm', 'https://amoka-retail.vercel.app/products/flattened-rice.jpg'),
  ('Rice flacks red medium 400gm', 'https://amoka-retail.vercel.app/products/flattened-rice.jpg'),
  ('Rice flacks red thick 500gm', 'https://amoka-retail.vercel.app/products/flattened-rice.jpg'),
  ('Manathakkali 100gm', 'https://amoka-retail.vercel.app/products/manathakkali.jpg'),
  ('Coriander seeds 250gm', 'https://amoka-retail.vercel.app/products/coriander-seeds.jpg'),
  ('Sundavathal 100gm', 'https://amoka-retail.vercel.app/products/turkey-berry.jpg'),
  ('Sundavathal 10kg', 'https://amoka-retail.vercel.app/products/turkey-berry.jpg'),
  ('Tamarind 500gm', 'https://amoka-retail.vercel.app/products/tamarind.jpg'),
  ('Sago 150gm', 'https://amoka-retail.vercel.app/products/sago.jpg'),
  ('Sago 500gm', 'https://amoka-retail.vercel.app/products/sago.jpg'),
  ('Puffed rice 200gm', 'https://amoka-retail.vercel.app/products/puffed-rice.jpg'),
  ('Puffed rice Mix 250gm', 'https://amoka-retail.vercel.app/products/puffed-rice.jpg'),
  ('Cow peas 500gm', 'https://amoka-retail.vercel.app/products/black-eyed-peas.jpg'),
  ('Cowpeas 10kg', 'https://amoka-retail.vercel.app/products/black-eyed-peas.jpg'),
  ('Green gram dal 500gm', 'https://amoka-retail.vercel.app/products/green-gram-split.jpg'),
  ('Moong Dhall 500gm', 'https://amoka-retail.vercel.app/products/moong-dal.jpg'),
  ('Moong Dhall 10kg', 'https://amoka-retail.vercel.app/products/moong-dal.jpg'),
  ('Broad beans 500gm', 'https://amoka-retail.vercel.app/products/broad-beans.jpg'),
  ('White chick beas 500gm', 'https://amoka-retail.vercel.app/products/chickpeas.jpg'),
  ('White chick peas 10kg', 'https://amoka-retail.vercel.app/products/chickpeas.jpg'),
  ('Channa Dhall 500gm', 'https://amoka-retail.vercel.app/products/chana-dal.jpg'),
  ('Urid Dhall Split 500gm', 'https://amoka-retail.vercel.app/products/urad-dal.jpg'),
  ('Red Beans 500gm', 'https://amoka-retail.vercel.app/products/red-beans.jpg'),
  ('Pachcha Pattani 500gm', 'https://amoka-retail.vercel.app/products/dried-green-peas.jpg'),
  ('Pacha Pattani 10kg', 'https://amoka-retail.vercel.app/products/dried-green-peas.jpg'),
  ('Green Peas 10kg', 'https://amoka-retail.vercel.app/products/dried-green-peas.jpg'),
  ('Raw Peanut 500gm', 'https://amoka-retail.vercel.app/products/raw-peanuts.jpg'),
  ('Rajma 500gm', 'https://amoka-retail.vercel.app/products/rajma.jpg'),
  ('Masoor Dhall 500gm', 'https://amoka-retail.vercel.app/products/masoor-dal.jpg'),
  ('Masoor dhall 10kg', 'https://amoka-retail.vercel.app/products/masoor-dal.jpg'),
  ('Dry chilli long 100gm', 'https://amoka-retail.vercel.app/products/dried-red-chilli.jpg'),
  ('Kashmir red chilli 100gm', 'https://amoka-retail.vercel.app/products/kashmiri-chilli.jpg'),
  ('Black mustard seeds 100gm', 'https://amoka-retail.vercel.app/products/mustard-seeds.jpg'),
  ('Fennel 100gm', 'https://amoka-retail.vercel.app/products/fennel-seeds.jpg'),
  ('Cumin seeds 100gm', 'https://amoka-retail.vercel.app/products/cumin-seeds.jpg'),
  ('Pepper seeds 100gm', 'https://amoka-retail.vercel.app/products/peppercorns.jpg'),
  ('Hors gram 500gm', 'https://amoka-retail.vercel.app/products/horse-gram.jpg'),
  ('Pearl millet 500gm', 'https://amoka-retail.vercel.app/products/pearl-millet.jpg'),
  ('White Solam 500gm', 'https://amoka-retail.vercel.app/products/sorghum.jpg'),
  ('Sesame oil (With shikakai FREE) 200ml', 'https://amoka-retail.vercel.app/products/sesame-oil.jpg'),
  ('Cold pressed sesame oil (With Kaduku FREE) 1L', 'https://amoka-retail.vercel.app/products/sesame-oil.jpg'),
  ('Cold pressed coconut oil (With Kaduku FREE) 1L', 'https://amoka-retail.vercel.app/products/coconut-oil.jpg'),
  ('Castor Oil 200ml', 'https://amoka-retail.vercel.app/products/castor-oil.jpg'),
  ('Mustor Oil 200ml', 'https://amoka-retail.vercel.app/products/mustard-oil.jpg'),
  ('Panipuri 200gm', 'https://amoka-retail.vercel.app/products/pani-puri.jpg'),
  ('Mix fryums 200gm', 'https://amoka-retail.vercel.app/products/fryums.jpg'),
  ('Mix fryums 10kg', 'https://amoka-retail.vercel.app/products/fryums.jpg'),
  ('Wheel Chips 100gm', 'https://amoka-retail.vercel.app/products/fryums.jpg'),
  ('Viral appalam 100gm', 'https://amoka-retail.vercel.app/products/fryums.jpg'),
  ('Onion Ring Appalam 100gm', 'https://amoka-retail.vercel.app/products/fryums.jpg'),
  ('Raw rice 1kg', 'https://amoka-retail.vercel.app/products/white-rice.jpg'),
  ('Karuppu kavuni rice 1kg', 'https://amoka-retail.vercel.app/products/black-rice.jpg'),
  ('Mappillai Samba Rice 1kg', 'https://amoka-retail.vercel.app/products/red-rice.jpg'),
  ('Red Rice 1kg', 'https://amoka-retail.vercel.app/products/red-rice.jpg'),
  ('Nattu Basmathi Rice 1kg', 'https://amoka-retail.vercel.app/products/basmati-rice.jpg'),
  ('Peanut Candy Cubes 100gm', 'https://amoka-retail.vercel.app/products/peanut-chikki.jpg'),
  ('Peanut Candy Cubes 200gm', 'https://amoka-retail.vercel.app/products/peanut-chikki.jpg'),
  ('Peanut Candy Bar 200gm', 'https://amoka-retail.vercel.app/products/peanut-chikki.jpg'),
  ('Peanut Candy Ball 100gm', 'https://amoka-retail.vercel.app/products/peanut-chikki.jpg'),
  ('Sesame Candy Ball 100gm', 'https://amoka-retail.vercel.app/products/sesame-balls.jpg'),
  ('Kerala Nenthiram Chips 200gm', 'https://amoka-retail.vercel.app/products/banana-chips.jpg'),
  ('Potato chips 100gm', 'https://amoka-retail.vercel.app/products/potato-chips.jpg'),
  ('Marapparai Murukku 200gm', 'https://amoka-retail.vercel.app/products/murukku.jpg'),
  ('White Murukku 200gm', 'https://amoka-retail.vercel.app/products/murukku.jpg'),
  ('Chilli Murukku 200gm', 'https://amoka-retail.vercel.app/products/murukku.jpg'),
  ('Kaisuthal Murukku 200gm', 'https://amoka-retail.vercel.app/products/murukku.jpg'),
  ('Kuzhal Murukku 200gm', 'https://amoka-retail.vercel.app/products/murukku.jpg'),
  ('Buttor Murukku 200gm', 'https://amoka-retail.vercel.app/products/murukku.jpg'),
  ('Achu Murukku 250gm', 'https://amoka-retail.vercel.app/products/achu-murukku.jpg'),
  ('Red ribbon Seeval 200gm', 'https://amoka-retail.vercel.app/products/ribbon-pakoda.jpg'),
  ('Ring Seeval 200gm', 'https://amoka-retail.vercel.app/products/ribbon-pakoda.jpg'),
  ('Red Sevu 200gm', 'https://amoka-retail.vercel.app/products/sev.jpg'),
  ('Sweet Sevu 200gm', 'https://amoka-retail.vercel.app/products/sev.jpg'),
  ('Garlic Mixture 200gm', 'https://amoka-retail.vercel.app/products/mixture.jpg'),
  ('Special Mixture 200gm', 'https://amoka-retail.vercel.app/products/mixture.jpg'),
  ('Corn Mixture 200gm', 'https://amoka-retail.vercel.app/products/mixture.jpg'),
  ('Bombay Mixture 200gm', 'https://amoka-retail.vercel.app/products/mixture.jpg'),
  ('Special Mixture (Attai) 80gm', 'https://amoka-retail.vercel.app/products/mixture.jpg'),
  ('Garlic Mixture (Attai) 80gm', 'https://amoka-retail.vercel.app/products/mixture.jpg'),
  ('Navathaniyam (Attai) 80gm', 'https://amoka-retail.vercel.app/products/mixture.jpg'),
  ('Green Pattani 200gm', 'https://amoka-retail.vercel.app/products/fried-peas.jpg'),
  ('Green Pattani (Attai) 80gm', 'https://amoka-retail.vercel.app/products/fried-peas.jpg'),
  ('Pattani 100gm', 'https://amoka-retail.vercel.app/products/fried-peas.jpg'),
  ('Osmania/Pinapple/Coconut/Peanut Biscuit 200gm', 'https://amoka-retail.vercel.app/products/osmania-biscuit.jpg'),
  ('Coconut Burfi 150gm', 'https://amoka-retail.vercel.app/products/coconut-burfi.jpg'),
  ('Coconut Cake 150gm', 'https://amoka-retail.vercel.app/products/coconut-burfi.jpg'),
  ('Pori Urundai 100gm', 'https://amoka-retail.vercel.app/products/pori-urundai.jpg'),
  ('Masala Pori 100gm', 'https://amoka-retail.vercel.app/products/masala-pori.jpg'),
  ('Almond 100gm', 'https://amoka-retail.vercel.app/products/almonds.jpg'),
  ('Cashew 100gm', 'https://amoka-retail.vercel.app/products/cashews.jpg'),
  ('Walnut 100gm', 'https://amoka-retail.vercel.app/products/walnuts.jpg'),
  ('Golden Raisin 100gm', 'https://amoka-retail.vercel.app/products/golden-raisins.jpg'),
  ('Black Raisin 100gm', 'https://amoka-retail.vercel.app/products/black-raisins.jpg'),
  ('Tamarind candy Jar', 'https://amoka-retail.vercel.app/products/tamarind-candy.jpg'),
  ('Croissant bread', 'https://amoka-retail.vercel.app/products/croissant.jpg'),
  ('Coconut Biscuts', 'https://amoka-retail.vercel.app/products/coconut-biscuits.jpg'),
  ('Peanut Biscuits', 'https://amoka-retail.vercel.app/products/peanut-cookies.jpg'),
  ('Pineapple Biscuits', 'https://amoka-retail.vercel.app/products/pineapple-cookies.jpg')
  ) as x(name, url)
 where lower(trim(p.name)) = lower(x.name) and coalesce(p.image_url, '') = '';

notify pgrst, 'reload schema';

-- =====================================================================
-- amoka.retail ERP & POS  |  41 - Customer tax invoices (Star Lucents Pte Ltd: LCL cargo, freight, delivery ...)
--   Free-text invoice lines with a GST code per line (ST 9% / ZR zero-rated / ES exempt / NT not taxable),
--   own customers with Customer ID and terms, advance / later payments, print in the company's format.
--   Every invoice and payment posts straight to the company's ledger (sales, GST output tax, debtors, bank)
--   and is counted in GST F5 (box 1 / 2 / 3 / 6 / 13), Profit & Loss and the debtors ageing.
-- Run once in Supabase SQL Editor (after 40).
-- =====================================================================

insert into role_permissions (area, role) values
  ('sg_invoices', 'ADMIN'), ('sg_invoices', 'ACCOUNTS'), ('sg_invoices', 'FINANCE'),
  ('sg_invoices_edit', 'ADMIN'), ('sg_invoices_edit', 'ACCOUNTS'), ('sg_invoices_edit', 'FINANCE'),
  ('sg_invoices_delete', 'ADMIN')
on conflict do nothing;

-- ---------------------------------------------------------------- company print details
alter table companies add column if not exists signature_url  text;   -- stamp + signature image (data URL, uploaded in Finance Settings)
alter table companies add column if not exists signatory_name text;
-- address, phone, email, bank, PayNow, signatory and signature are typed in Finance Settings (kept out of the code)

-- invoice number prefix per company: STAR/INV-15082026 (prefix + date; -2, -3 ... for more on the same day)
alter table sg_settings add column if not exists inv_prefix text not null default 'INV-';
insert into sg_settings (company_id) select id from companies on conflict do nothing;
update sg_settings s set inv_prefix = 'STAR/INV-' from companies c where c.id = s.company_id and c.code = 'SLPTE' and s.inv_prefix = 'INV-';

-- income account for these invoices
create or replace function sg_seed_service_income() returns void
language sql security definer set search_path = public as $$
  insert into sg_accounts (company_id, code, name, type, sub_type)
  select id, '4200', 'Freight, cargo & delivery income', 'INCOME', 'SERVICE_INCOME' from companies
  on conflict (company_id, code) do nothing
$$;
select sg_seed_service_income();

-- ---------------------------------------------------------------- tables
create table if not exists sg_customers (
  id          bigint generated always as identity primary key,
  company_id  bigint not null references companies(id),
  code        text not null,                 -- Customer ID printed on the invoice (e.g. 156)
  name        text not null,
  address     text,
  phone       text,
  email       text,
  terms_days  int not null default 45 check (terms_days >= 0),
  is_active   boolean not null default true,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (company_id, code)
);

create table if not exists sg_invoices (
  id            bigint generated always as identity primary key,
  company_id    bigint not null references companies(id),
  invoice_no    text not null,
  inv_date      date not null default current_date,
  customer_id   bigint not null references sg_customers(id),
  cust_code     text, cust_name text, cust_address text, cust_phone text, cust_email text,   -- as printed
  terms_days    int not null default 45,
  due_date      date,
  subject       text,                          -- e.g. LCL From Madurai to Singapore
  cargo         text,                          -- e.g. Garments
  container_no  text,
  notes         text,
  gst_rate      numeric(5,2) not null default 9,
  subtotal      numeric(16,2) not null default 0,
  gst           numeric(16,2) not null default 0,
  total         numeric(16,2) not null default 0,
  paid          numeric(16,2) not null default 0,
  status        text not null default 'ACTIVE' check (status in ('ACTIVE','VOID')),
  void_reason   text,
  created_by    uuid default auth.uid(),
  created_by_name text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (company_id, invoice_no)
);
create index if not exists sg_invoices_date_idx on sg_invoices (company_id, inv_date desc);

create table if not exists sg_invoice_lines (
  id          bigint generated always as identity primary key,
  invoice_id  bigint not null references sg_invoices(id) on delete cascade,
  line_no     int not null,
  description text not null,                   -- may have a second line, e.g. "(One and half Pallet charges - $600)"
  tax_code    text not null default 'ST' check (tax_code in ('ST','ZR','ES','NT')),
  amount      numeric(16,2) not null default 0,
  account_id  bigint references sg_accounts(id) -- income account (default 4200)
);
create index if not exists sg_invoice_lines_inv_idx on sg_invoice_lines (invoice_id);

create table if not exists sg_invoice_payments (
  id          bigint generated always as identity primary key,
  invoice_id  bigint not null references sg_invoices(id),
  pay_date    date not null default current_date,
  amount      numeric(16,2) not null check (amount > 0),
  account_id  bigint not null references sg_accounts(id),   -- bank / cash account received into
  reference   text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists sg_invoice_payments_inv_idx on sg_invoice_payments (invoice_id);

-- ---------------------------------------------------------------- ledger posting
/** Post (or remove) the journal of one invoice: Dr debtors / Cr income per account / Cr GST output tax. */
create or replace function sg_post_invoice(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v sg_invoices%rowtype; lines jsonb;
begin
  select * into v from sg_invoices where id = p_id;
  if v.id is null then return; end if;
  if v.status = 'VOID' then
    delete from sg_journals where company_id = v.company_id and source = 'SINV' and source_id = v.id;
    return;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('acc', acc, 'cr', amt, 'memo', 'Income')), '[]'::jsonb) into lines
    from (select coalesce(account_id, sg_acc(v.company_id, 'SERVICE_INCOME'), sg_acc(v.company_id, 'SALES')) acc, sum(amount) amt
            from sg_invoice_lines where invoice_id = v.id group by 1) x;
  lines := lines || jsonb_build_array(
    jsonb_build_object('acc', sg_acc(v.company_id, 'AR'), 'dr', v.total, 'party_type', 'SGCUST', 'party_id', v.customer_id),
    jsonb_build_object('acc', sg_acc(v.company_id, 'GST_OUTPUT'), 'cr', v.gst));
  perform sg_write_journal(v.company_id, 'SINV', v.id, v.inv_date, v.invoice_no, v.subject,
                           'Customer invoice · ' || coalesce(v.cust_name, ''), md5(v.total::text || v.inv_date), lines);
end $$;

create or replace function sg_post_invoice_payment(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare p sg_invoice_payments%rowtype; v sg_invoices%rowtype;
begin
  select * into p from sg_invoice_payments where id = p_id;
  select * into v from sg_invoices where id = p.invoice_id;
  perform sg_write_journal(v.company_id, 'SIPAY', p.id, p.pay_date, v.invoice_no, p.reference,
    'Payment received · ' || coalesce(v.cust_name, ''), md5(p.amount::text || p.pay_date), jsonb_build_array(
      jsonb_build_object('acc', p.account_id, 'dr', p.amount),
      jsonb_build_object('acc', sg_acc(v.company_id, 'AR'), 'cr', p.amount, 'party_type', 'SGCUST', 'party_id', v.customer_id)));
end $$;

-- ---------------------------------------------------------------- functions used by the portal
/** Next invoice number for a company and date: prefix + DDMMYYYY, then -2, -3 ... */
create or replace function sg_next_invoice_no(p_company bigint, p_date date) returns text
language plpgsql stable security definer set search_path = public as $$
declare base text; n int := 1;
begin
  select coalesce(inv_prefix, 'INV-') || to_char(p_date, 'DDMMYYYY') into base from sg_settings where company_id = p_company;
  base := coalesce(base, 'INV-' || to_char(p_date, 'DDMMYYYY'));
  if not exists (select 1 from sg_invoices where company_id = p_company and invoice_no = base) then return base; end if;
  loop
    n := n + 1;
    exit when not exists (select 1 from sg_invoices where company_id = p_company and invoice_no = base || '-' || n);
  end loop;
  return base || '-' || n;
end $$;

/**
 * Create or change an invoice.
 * p: {id?, company_id, invoice_no?, inv_date, customer_id, terms_days?, subject, cargo, container_no, notes,
 *     lines: [{description, tax_code, amount, account_id?}]}
 */
create or replace function sg_save_invoice(p jsonb) returns sg_invoices
language plpgsql security definer set search_path = public as $$
declare
  v sg_invoices%rowtype; o sg_invoices%rowtype; c sg_customers%rowtype; co companies%rowtype;
  v_date date := coalesce(nullif(p->>'inv_date','')::date, (now() at time zone 'Asia/Singapore')::date);
  v_no text := nullif(trim(coalesce(p->>'invoice_no','')), '');
  v_terms int; v_rate numeric; v_sub numeric; v_st numeric; v_gst numeric; l jsonb; i int := 0;
begin
  if nullif(p->>'id','') is null then perform assert_can('sg_invoices');
  else
    perform assert_can('sg_invoices_edit');
    select * into o from sg_invoices where id = (p->>'id')::bigint for update;
    if o.id is null then raise exception 'Invoice not found'; end if;
    if o.status = 'VOID' then raise exception 'This invoice is deleted (void) and cannot be changed'; end if;
    if sg_period_locked(o.company_id, o.inv_date) then raise exception 'GST quarter of % is locked (F5 filed)', to_char(o.inv_date, 'DD/MM/YYYY'); end if;
  end if;
  select * into co from companies where id = coalesce(o.company_id, (p->>'company_id')::bigint);
  if co.id is null then raise exception 'Choose the company'; end if;
  if sg_period_locked(co.id, v_date) then raise exception 'GST quarter of % is locked (F5 filed)', to_char(v_date, 'DD/MM/YYYY'); end if;
  select * into c from sg_customers where id = (p->>'customer_id')::bigint and company_id = co.id;
  if c.id is null then raise exception 'Choose the customer'; end if;
  if jsonb_array_length(coalesce(p->'lines', '[]')) = 0 then raise exception 'Add at least one line'; end if;
  for l in select * from jsonb_array_elements(p->'lines') loop
    if trim(coalesce(l->>'description','')) = '' then raise exception 'Every line needs a description'; end if;
    if coalesce(l->>'tax_code','ST') not in ('ST','ZR','ES','NT') then raise exception 'Unknown tax code %', l->>'tax_code'; end if;
  end loop;

  v_terms := coalesce(nullif(p->>'terms_days','')::int, c.terms_days);
  v_rate  := case when co.gst_registered then coalesce(o.gst_rate, co.tax_rate, 9) else 0 end;
  select round(coalesce(sum(coalesce(nullif(x->>'amount','')::numeric, 0)), 0), 2),
         round(coalesce(sum(coalesce(nullif(x->>'amount','')::numeric, 0)) filter (where coalesce(x->>'tax_code','ST') = 'ST'), 0), 2)
    into v_sub, v_st from jsonb_array_elements(p->'lines') x;
  v_gst := round(v_st * v_rate / 100, 2);
  if o.id is not null and v_sub + v_gst < o.paid then
    raise exception 'New total % is less than the % already received', v_sub + v_gst, o.paid;
  end if;

  if o.id is null then
    v_no := coalesce(v_no, sg_next_invoice_no(co.id, v_date));
    if exists (select 1 from sg_invoices where company_id = co.id and invoice_no = v_no) then raise exception 'Invoice number % is already used', v_no; end if;
    insert into sg_invoices (company_id, invoice_no, inv_date, customer_id, terms_days, gst_rate, created_by_name)
    values (co.id, v_no, v_date, c.id, v_terms, v_rate, (select full_name from profiles where id = auth.uid()))
    returning * into v;
  else
    v_no := coalesce(v_no, o.invoice_no);
    if v_no <> o.invoice_no and exists (select 1 from sg_invoices where company_id = co.id and invoice_no = v_no) then
      raise exception 'Invoice number % is already used', v_no;
    end if;
    v := o;
  end if;

  update sg_invoices set
    invoice_no = v_no, inv_date = v_date, customer_id = c.id,
    cust_code = c.code, cust_name = c.name, cust_address = c.address, cust_phone = c.phone, cust_email = c.email,
    terms_days = v_terms, due_date = v_date + v_terms,
    subject = nullif(p->>'subject',''), cargo = nullif(p->>'cargo',''), container_no = nullif(p->>'container_no',''), notes = nullif(p->>'notes',''),
    subtotal = v_sub, gst = v_gst, total = v_sub + v_gst, updated_at = now()
  where id = v.id returning * into v;

  delete from sg_invoice_lines where invoice_id = v.id;
  for l in select * from jsonb_array_elements(p->'lines') loop
    i := i + 1;
    insert into sg_invoice_lines (invoice_id, line_no, description, tax_code, amount, account_id)
    values (v.id, i, trim(l->>'description'), coalesce(l->>'tax_code','ST'), round(coalesce(nullif(l->>'amount','')::numeric, 0), 2),
            (select id from sg_accounts where id = nullif(l->>'account_id','')::bigint and company_id = co.id and type = 'INCOME'));
  end loop;
  perform sg_post_invoice(v.id);
  return v;
end $$;

/** Delete (void) an invoice. Payments must be removed first. */
create or replace function sg_void_invoice(p_id bigint, p_reason text default null) returns sg_invoices
language plpgsql security definer set search_path = public as $$
declare v sg_invoices%rowtype;
begin
  perform assert_can('sg_invoices_delete');
  select * into v from sg_invoices where id = p_id for update;
  if v.id is null then raise exception 'Invoice not found'; end if;
  if v.status = 'VOID' then return v; end if;
  if sg_period_locked(v.company_id, v.inv_date) then raise exception 'GST quarter is locked (F5 filed)'; end if;
  if exists (select 1 from sg_invoice_payments where invoice_id = v.id) then raise exception 'Remove the payments of this invoice first'; end if;
  update sg_invoices set status = 'VOID', void_reason = nullif(p_reason, ''), updated_at = now() where id = v.id returning * into v;
  perform sg_post_invoice(v.id);
  return v;
end $$;

/** Record a payment received. p: {invoice_id, pay_date, amount, account_id, reference} */
create or replace function sg_add_invoice_payment(p jsonb) returns sg_invoice_payments
language plpgsql security definer set search_path = public as $$
declare v sg_invoices%rowtype; r sg_invoice_payments%rowtype; amt numeric := round(coalesce(nullif(p->>'amount','')::numeric, 0), 2);
  d date := coalesce(nullif(p->>'pay_date','')::date, (now() at time zone 'Asia/Singapore')::date);
begin
  perform assert_can('sg_invoices');
  select * into v from sg_invoices where id = (p->>'invoice_id')::bigint for update;
  if v.id is null or v.status = 'VOID' then raise exception 'Invoice not found'; end if;
  if amt <= 0 then raise exception 'Enter the amount received'; end if;
  if amt > v.total - v.paid + 0.004 then raise exception 'Amount is more than the balance (%)', v.total - v.paid; end if;
  if sg_period_locked(v.company_id, d) then raise exception 'GST quarter is locked (F5 filed)'; end if;
  if not exists (select 1 from sg_accounts where id = (p->>'account_id')::bigint and company_id = v.company_id and sub_type in ('BANK','CASH')) then
    raise exception 'Choose the bank / cash account';
  end if;
  insert into sg_invoice_payments (invoice_id, pay_date, amount, account_id, reference)
  values (v.id, d, amt, (p->>'account_id')::bigint, nullif(p->>'reference','')) returning * into r;
  update sg_invoices set paid = paid + amt where id = v.id;
  perform sg_post_invoice_payment(r.id);
  return r;
end $$;

create or replace function sg_delete_invoice_payment(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r sg_invoice_payments%rowtype; v sg_invoices%rowtype;
begin
  perform assert_can('sg_invoices_delete');
  select * into r from sg_invoice_payments where id = p_id;
  if r.id is null then return; end if;
  select * into v from sg_invoices where id = r.invoice_id for update;
  if sg_period_locked(v.company_id, r.pay_date) then raise exception 'GST quarter is locked (F5 filed)'; end if;
  delete from sg_journals where company_id = v.company_id and source = 'SIPAY' and source_id = r.id;
  delete from sg_invoice_payments where id = r.id;
  update sg_invoices set paid = greatest(0, paid - r.amount) where id = v.id;
end $$;

-- ---------------------------------------------------------------- GST F5: these invoices included
create or replace function sg_gst_f5(p_company bigint, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = public as $$
  with s as (
    select case when d.type = 'RETURN' then -1 else 1 end as sg, d.total - d.tax as net, d.tax,
           coalesce((select sum(line_total) from sales_lines where doc_id = d.id), 0) as gross,
           coalesce((select sum(line_total) from sales_lines where doc_id = d.id and tax_rate = 0), 0) as zr_gross, d.discount
    from sales_docs d
    where d.company_id = p_company and d.type in ('INVOICE','RETURN') and d.status <> 'VOID'
      and (d.doc_date at time zone 'Asia/Singapore')::date between p_from and p_to
  ), sv as (
    select sg, net, tax, case when gross > 0 then round(zr_gross * (gross - discount) / gross, 2) else 0 end as zr from s
  ), ci as (   -- customer invoices (sg_invoices) by tax code
    select coalesce(sum(l.amount) filter (where l.tax_code = 'ST'), 0) as st,
           coalesce(sum(l.amount) filter (where l.tax_code = 'ZR'), 0) as zr,
           coalesce(sum(l.amount) filter (where l.tax_code = 'ES'), 0) as es,
           coalesce(sum(l.amount) filter (where l.tax_code = 'NT'), 0) as nt,
           (select coalesce(sum(gst), 0) from sg_invoices where company_id = p_company and status = 'ACTIVE' and inv_date between p_from and p_to) as gst,
           (select count(*) from sg_invoices where company_id = p_company and status = 'ACTIVE' and inv_date between p_from and p_to) as n
    from sg_invoice_lines l join sg_invoices i on i.id = l.invoice_id
    where i.company_id = p_company and i.status = 'ACTIVE' and i.inv_date between p_from and p_to
  ), pu as (
    select case when x.type = 'RETURN' then -1 else 1 end as sg, x.total - x.tax as net, x.tax
    from purchase_docs x
    where x.company_id = p_company and x.type in ('GRN','RETURN') and x.status <> 'VOID'
      and (x.doc_date at time zone 'Asia/Singapore')::date between p_from and p_to
  ), bi as (
    select * from sg_bills where company_id = p_company and bill_date between p_from and p_to
  ), oi as (   -- other income in the ledger (customer invoices are counted above)
    select coalesce(sum(l.credit - l.debit), 0) as v
    from sg_journal_lines l join sg_journals j on j.id = l.journal_id join sg_accounts a on a.id = l.account_id
    where j.company_id = p_company and j.jdate between p_from and p_to and a.type = 'INCOME' and a.sub_type is distinct from 'SALES'
      and j.source <> 'SINV'
  ), b as (
    select
      coalesce((select sum(sg * (net - zr)) from sv), 0) + (select st from ci) as box1,
      coalesce((select sum(sg * zr) from sv), 0) + (select zr from ci) as box2,
      (select es from ci) as box3,
      coalesce((select sum(sg * net) from pu where tax <> 0), 0)
        + coalesce((select sum(amount) from bi where kind = 'EXPENSE' and gst_code in ('TX','ZP')), 0)
        + coalesce((select sum(amount) from bi where kind = 'IMPORT_GST'), 0) as box5,
      coalesce((select sum(sg * tax) from sv), 0) + (select gst from ci) as box6,
      coalesce((select sum(sg * tax) from pu), 0)
        + coalesce((select sum(gst_amount) from bi where gst_code in ('TX','IM')), 0) as box7,
      (select v from oi) + (select nt from ci) as other_income,
      (select count(*) from sv) as sales_docs, (select count(*) from pu) as purchase_docs, (select count(*) from bi) as bills,
      (select n from ci) as customer_invoices
  )
  select case when can('sg_accounts') then jsonb_build_object(
    'box1', round(box1, 2), 'box2', round(box2, 2), 'box3', round(box3, 2), 'box4', round(box1 + box2 + box3, 2),
    'box5', round(box5, 2), 'box6', round(box6, 2), 'box7', round(box7, 2), 'box8', round(box6 - box7, 2),
    'box13', round(box1 + box2 + box3 + other_income, 2),
    'sales_docs', sales_docs, 'purchase_docs', purchase_docs, 'bills', bills, 'customer_invoices', customer_invoices) end
  from b
$$;

-- ---------------------------------------------------------------- security
alter table sg_customers enable row level security;
alter table sg_invoices enable row level security;
alter table sg_invoice_lines enable row level security;
alter table sg_invoice_payments enable row level security;
drop policy if exists "sgc_read" on sg_customers;
drop policy if exists "sgc_add" on sg_customers;
drop policy if exists "sgc_edit" on sg_customers;
drop policy if exists "sgc_del" on sg_customers;
drop policy if exists "sgi_read" on sg_invoices;
drop policy if exists "sgil_read" on sg_invoice_lines;
drop policy if exists "sgip_read" on sg_invoice_payments;
create policy "sgc_read" on sg_customers for select to authenticated using (can('sg_invoices') or can('sg_accounts'));
create policy "sgc_add"  on sg_customers for insert to authenticated with check (can('sg_invoices'));
create policy "sgc_edit" on sg_customers for update to authenticated using (can('sg_invoices_edit')) with check (can('sg_invoices_edit'));
create policy "sgc_del"  on sg_customers for delete to authenticated using (can('sg_invoices_delete'));
create policy "sgi_read"  on sg_invoices         for select to authenticated using (can('sg_invoices') or can('sg_accounts'));
create policy "sgil_read" on sg_invoice_lines    for select to authenticated using (can('sg_invoices') or can('sg_accounts'));
create policy "sgip_read" on sg_invoice_payments for select to authenticated using (can('sg_invoices') or can('sg_accounts'));
grant select, insert, update, delete on sg_customers to authenticated;
grant select on sg_invoices, sg_invoice_lines, sg_invoice_payments to authenticated;

revoke execute on function sg_post_invoice(bigint) from public, anon, authenticated;
revoke execute on function sg_post_invoice_payment(bigint) from public, anon, authenticated;
revoke execute on function sg_seed_service_income() from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['sg_next_invoice_no(bigint, date)','sg_save_invoice(jsonb)','sg_void_invoice(bigint, text)',
                           'sg_add_invoice_payment(jsonb)','sg_delete_invoice_payment(bigint)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';

-- =====================================================================
-- amoka.retail ERP & POS  |  42 - Customer invoice numbers: prefix + YYMM + running number per month
--   Star Lucents Pte Ltd: STARINV2608001, STARINV2608002 ... STARINV2609001 (restarts each month).
--   Deleted (void) invoices keep their number, so numbers are never given out twice.
-- Run once in Supabase SQL Editor (after 41).
-- =====================================================================

alter table sg_settings alter column inv_prefix set default 'INV';
update sg_settings set inv_prefix = 'INV' where inv_prefix = 'INV-';
update sg_settings s set inv_prefix = 'STARINV' from companies c
 where c.id = s.company_id and c.code = 'SLPTE' and s.inv_prefix in ('STAR/INV-', 'INV');

/** Next invoice number for a company and date: prefix + YYMM + 3-digit running number in that month. */
create or replace function sg_next_invoice_no(p_company bigint, p_date date) returns text
language plpgsql stable security definer set search_path = public as $$
declare base text; n int;
begin
  select coalesce(nullif(trim(inv_prefix), ''), 'INV') into base from sg_settings where company_id = p_company;
  base := coalesce(base, 'INV') || to_char(p_date, 'YYMM');
  select coalesce(max(substr(invoice_no, length(base) + 1)::int), 0) + 1 into n
    from sg_invoices
   where company_id = p_company and left(invoice_no, length(base)) = base
     and substr(invoice_no, length(base) + 1) ~ '^[0-9]{1,6}$';
  return base || lpad(n::text, 3, '0');
end $$;
revoke execute on function sg_next_invoice_no(bigint, date) from public, anon;
grant execute on function sg_next_invoice_no(bigint, date) to authenticated;

notify pgrst, 'reload schema';

-- =====================================================================
-- amoka.retail ERP & POS  |  43 - Default payment terms (days) per company for customer invoices
--   Used for new invoice customers and new invoices (each customer can still have its own terms).
-- Run once in Supabase SQL Editor (after 42).
-- =====================================================================

alter table sg_settings add column if not exists default_terms_days int not null default 45 check (default_terms_days >= 0);

notify pgrst, 'reload schema';

-- =====================================================================
-- amoka.retail ERP & POS  |  44 - Customer invoice payment terms default to COD (0 days)
--   0 days prints as "COD". Customers / invoices still on the old 45-day default are set to COD.
-- Run once in Supabase SQL Editor (after 43).
-- =====================================================================

alter table sg_settings  alter column default_terms_days set default 0;
alter table sg_customers alter column terms_days set default 0;
alter table sg_invoices  alter column terms_days set default 0;
update sg_settings  set default_terms_days = 0 where default_terms_days = 45;
update sg_customers set terms_days = 0 where terms_days = 45;
update sg_invoices  set terms_days = 0, due_date = inv_date where terms_days = 45 and status = 'ACTIVE' and paid = 0;

notify pgrst, 'reload schema';

-- =====================================================================
-- amoka.retail ERP & POS  |  45 - Invoice customers: UEN (optional), printed under "Bill To"
-- Run once in Supabase SQL Editor (after 44).
-- =====================================================================

alter table sg_customers add column if not exists uen text;
alter table sg_invoices  add column if not exists cust_uen text;   -- as printed

-- copy the customer's UEN onto the invoice when it is created or saved (not on payments / void)
create or replace function trg_sg_invoice_uen() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or (new.updated_at is distinct from old.updated_at and new.status = 'ACTIVE') then
    new.cust_uen := (select nullif(trim(uen), '') from sg_customers where id = new.customer_id);
  end if;
  return new;
end $$;
drop trigger if exists sg_invoices_uen on sg_invoices;
create trigger sg_invoices_uen before insert or update on sg_invoices for each row execute function trg_sg_invoice_uen();
revoke execute on function trg_sg_invoice_uen() from public, anon, authenticated;

notify pgrst, 'reload schema';

-- =====================================================================
-- amoka.retail ERP & POS  |  46 - Footer note printed automatically on every customer invoice
--   (contact person, thank-you text ...). Typed in Finance Settings.
-- Run once in Supabase SQL Editor (after 45).
-- =====================================================================

alter table sg_settings add column if not exists inv_footer text;

notify pgrst, 'reload schema';

-- =====================================================================
-- amoka.retail ERP & POS  |  47 - Dashboard and reports per company
--   Amoka Trading and Star Lucents Pte Ltd each see only their own invoices, receipts and stock:
--   dashboard, sales report, debtors / creditors ageing, customer statement, customer outstanding.
--   New optional parameter p_company (null = all companies, as before).
-- Run once in Supabase SQL Editor (after 46).
-- =====================================================================

drop function if exists dashboard_summary(bigint);
drop function if exists report_sales(date, date, text, bigint);
drop function if exists report_aging(text);
drop function if exists customer_statement(bigint, date, date);
drop function if exists report_customer_outstanding(date, uuid, bigint);

create or replace function dashboard_summary(p_location bigint default null, p_company bigint default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := current_date;
  v_week date := date_trunc('week', current_date)::date;
  v_month date := date_trunc('month', current_date)::date;
begin
  if not is_active_user() then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'sales', (select jsonb_build_object(
        'today', coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_today), 0),
        'week',  coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_week), 0),
        'month', coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_month), 0),
        'today_count', count(*) filter (where doc_date >= v_today and type = 'INVOICE'),
        'month_count', count(*) filter (where doc_date >= v_month and type = 'INVOICE'))
      from sales_docs where type in ('INVOICE','RETURN') and status <> 'VOID' and doc_date >= least(v_week, v_month)
        and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)),
    'purchase_month', (select coalesce(sum(total), 0) from purchase_docs
        where type = 'GRN' and status <> 'VOID' and doc_date >= v_month and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)),
    'receivable', (select jsonb_build_object(
        'total', coalesce(sum(total - paid - credited), 0),
        'overdue', coalesce(sum(total - paid - credited) filter (where due_date < v_today), 0))
      from sales_docs where type = 'INVOICE' and status <> 'VOID' and total - paid - credited > 0
        and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)),
    'payable', (select coalesce(sum(total - paid - credited), 0) from purchase_docs
        where type = 'GRN' and status <> 'VOID' and total - paid - credited > 0 and (p_company is null or company_id = p_company)),
    'open_orders', (select count(*) from sales_docs where type = 'ORDER' and status = 'OPEN'
        and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)),
    'low_stock', (select coalesce(jsonb_agg(x), '[]') from (
        select p.id, p.code, p.name, p.min_stock, coalesce(sum(s.qty), 0) as qty
        from products p left join stocks s on s.product_id = p.id and (p_location is null or s.location_id = p_location)
          and (p_company is null or s.location_id in (select id from locations where company_id = p_company))
        where p.is_active and p.track_stock
        group by p.id having coalesce(sum(s.qty), 0) <= p.min_stock
        order by coalesce(sum(s.qty), 0) - p.min_stock limit 10) x),
    'sales_by_day', (select coalesce(jsonb_agg(jsonb_build_object('date', d::date, 'total', coalesce(t.total, 0)) order by d), '[]')
        from generate_series(v_today - 29, v_today, interval '1 day') d
        left join (select doc_date::date as day, sum(total) as total from sales_docs
                    where type = 'INVOICE' and status <> 'VOID' and doc_date >= v_today - 29
                      and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)
                    group by 1) t on t.day = d::date),
    'top_products', (select coalesce(jsonb_agg(x), '[]') from (
        select l.product_id, max(l.description) as name, sum(l.qty) as qty, sum(l.line_total) as amount
        from sales_lines l join sales_docs d on d.id = l.doc_id
        where d.type = 'INVOICE' and d.status <> 'VOID' and d.doc_date >= v_month
          and (p_location is null or d.location_id = p_location) and (p_company is null or d.company_id = p_company)
        group by l.product_id order by sum(l.line_total) desc limit 8) x),
    'top_salesmen', (select coalesce(jsonb_agg(x), '[]') from (
        select pr.full_name as name, count(*) as count, sum(d.total) as amount
        from sales_docs d join profiles pr on pr.id = d.user_id
        where d.type = 'INVOICE' and d.status <> 'VOID' and d.doc_date >= v_month and (p_company is null or d.company_id = p_company)
        group by pr.full_name order by sum(d.total) desc limit 8) x)
  );
end $$;

create or replace function report_sales(p_from date, p_to date, p_group text default 'day', p_location bigint default null, p_company bigint default null)
returns table (key text, label text, qty numeric, amount numeric, cost numeric, profit numeric, invoices bigint)
language sql stable security definer set search_path = public as $$
  with lines as (
    select d.id as doc_id, d.type, d.doc_date, d.customer_id, d.user_id, l.product_id,
           case when d.type = 'RETURN' then -1 else 1 end as s,
           l.qty, l.cost,
           -- line amount after doc discount, excluding tax
           l.line_total * case when d.subtotal + d.discount = 0 then 1
                               else (d.total - d.tax) / nullif((select sum(line_total) from sales_lines where doc_id = d.id), 0) end as amt
    from sales_docs d join sales_lines l on l.doc_id = d.id
    where is_active_user() and d.type in ('INVOICE','RETURN') and d.status <> 'VOID'
      and d.doc_date::date between p_from and p_to and (p_location is null or d.location_id = p_location) and (p_company is null or d.company_id = p_company)
  )
  select k.key, k.label, round(sum(s * qty), 3), round(sum(s * amt), 2), round(sum(s * qty * cost), 2),
         round(sum(s * amt) - sum(s * qty * cost), 2),
         count(distinct doc_id) filter (where type = 'INVOICE')
  from lines
  cross join lateral (
    select case p_group
             when 'product'  then product_id::text
             when 'customer' then coalesce(customer_id::text, '0')
             when 'salesman' then user_id::text
             when 'category' then coalesce((select category_id::text from products where id = product_id), '0')
             else to_char(doc_date, 'YYYY-MM-DD') end as key,
           case p_group
             when 'product'  then (select code || ' - ' || name from products where id = product_id)
             when 'customer' then coalesce((select name from customers where id = customer_id), 'Walk-in')
             when 'salesman' then (select full_name from profiles where id = user_id)
             when 'category' then coalesce((select c.name from products p join categories c on c.id = p.category_id where p.id = product_id), 'Uncategorised')
             else to_char(doc_date, 'YYYY-MM-DD') end as label
  ) k
  group by k.key, k.label
  order by case when p_group = 'day' then k.key end, sum(s * amt) desc
$$;

create or replace function report_aging(p_kind text default 'CUSTOMER', p_company bigint default null)
returns table (party_id bigint, name text, current_amt numeric, d30 numeric, d60 numeric, d90 numeric, over90 numeric, total numeric)
language sql stable security definer set search_path = public as $$
  with open_docs as (
    select d.customer_id as pid, c.name, coalesce(d.due_date, d.doc_date::date) as due, d.total - d.paid - d.credited as amt
    from sales_docs d join customers c on c.id = d.customer_id
    where p_kind = 'CUSTOMER' and d.type = 'INVOICE' and d.status <> 'VOID' and d.total - d.paid - d.credited > 0.004
      and (p_company is null or d.company_id = p_company)
    union all
    select d.supplier_id, s.name, coalesce(d.due_date, d.doc_date::date), d.total - d.paid - d.credited
    from purchase_docs d join suppliers s on s.id = d.supplier_id
    where p_kind = 'SUPPLIER' and d.type = 'GRN' and d.status <> 'VOID' and d.total - d.paid - d.credited > 0.004
      and (p_company is null or d.company_id = p_company)
  )
  select pid, name,
         sum(amt) filter (where current_date - due <= 0),
         sum(amt) filter (where current_date - due between 1 and 30),
         sum(amt) filter (where current_date - due between 31 and 60),
         sum(amt) filter (where current_date - due between 61 and 90),
         sum(amt) filter (where current_date - due > 90),
         sum(amt)
  from open_docs where is_active_user()
  group by pid, name order by sum(amt) desc
$$;

create or replace function customer_statement(p_customer bigint, p_from date, p_to date, p_company bigint default null)
returns table (tx_date timestamptz, doc_no text, kind text, debit numeric, credit numeric, balance numeric)
language sql stable security definer set search_path = public as $$
  with opening as (
    select coalesce(sum(case when type = 'INVOICE' then total else -total end), 0)
         - coalesce((select sum(amount) from receipts where customer_id = p_customer and status = 'ACTIVE' and receipt_date::date < p_from and (p_company is null or company_id = p_company)), 0) as bal
    from sales_docs where customer_id = p_customer and type in ('INVOICE','RETURN') and status <> 'VOID' and doc_date::date < p_from and (p_company is null or company_id = p_company)
  ), tx as (
    select doc_date as tx_date, doc_no, type as kind,
           case when type = 'INVOICE' then total else 0 end as debit,
           case when type = 'RETURN' then total else 0 end as credit
    from sales_docs where customer_id = p_customer and type in ('INVOICE','RETURN') and status <> 'VOID'
      and doc_date::date between p_from and p_to and (p_company is null or company_id = p_company)
    union all
    select receipt_date, receipt_no, 'RECEIPT', 0, amount from receipts
    where customer_id = p_customer and status = 'ACTIVE' and receipt_date::date between p_from and p_to and (p_company is null or company_id = p_company)
  )
  select null::timestamptz, 'OPENING', 'OPENING', null::numeric, null::numeric, bal from opening where is_active_user()
  union all
  select tx_date, doc_no, kind, debit, credit,
         (select bal from opening) + sum(debit - credit) over (order by tx_date, doc_no)
  from tx where is_active_user()
$$;

create or replace function report_customer_outstanding(p_as_of date default current_date, p_salesman uuid default null, p_area bigint default null, p_company bigint default null)
returns table (customer_id bigint, code text, name text, phone text, area text, salesman text,
               invoiced numeric, returned numeric, received numeric, balance numeric, overdue numeric, oldest_due date)
language sql stable security definer set search_path = public as $$
  with inv as (
    select customer_id,
           sum(total) filter (where type = 'INVOICE') as invoiced,
           sum(total) filter (where type = 'RETURN') as returned
    from sales_docs
    where type in ('INVOICE','RETURN') and status <> 'VOID' and customer_id is not null and doc_date::date <= p_as_of and (p_company is null or company_id = p_company)
    group by customer_id
  ), rec as (
    select customer_id, sum(amount) as received from receipts
    where status = 'ACTIVE' and customer_id is not null and receipt_date::date <= p_as_of and (p_company is null or company_id = p_company) group by customer_id
  ), due as (
    select customer_id, sum(total - paid - credited) as overdue, min(due_date) as oldest_due
    from sales_docs
    where type = 'INVOICE' and status <> 'VOID' and total - paid - credited > 0.004 and due_date < p_as_of and (p_company is null or company_id = p_company)
    group by customer_id
  )
  select c.id, c.code, c.name, c.phone, a.name, pr.full_name,
         coalesce(inv.invoiced, 0), coalesce(inv.returned, 0), coalesce(rec.received, 0),
         coalesce(inv.invoiced, 0) - coalesce(inv.returned, 0) - coalesce(rec.received, 0),
         coalesce(due.overdue, 0), due.oldest_due
  from customers c
  left join inv on inv.customer_id = c.id
  left join rec on rec.customer_id = c.id
  left join due on due.customer_id = c.id
  left join areas a on a.id = c.area_id
  left join profiles pr on pr.id = c.salesman_id
  where is_active_user()
    and (p_salesman is null or c.salesman_id = p_salesman)
    and (p_area is null or c.area_id = p_area)
    and abs(coalesce(inv.invoiced, 0) - coalesce(inv.returned, 0) - coalesce(rec.received, 0)) > 0.004
  order by 10 desc
$$;

do $do$
declare f text;
begin
  foreach f in array array['dashboard_summary(bigint, bigint)', 'report_sales(date, date, text, bigint, bigint)', 'report_aging(text, bigint)',
                           'customer_statement(bigint, date, date, bigint)', 'report_customer_outstanding(date, uuid, bigint, bigint)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $do$;

notify pgrst, 'reload schema';

-- =====================================================================
-- amoka.retail ERP & POS  |  48 - Container invoice to Amoka: purchase price without GST
--   Star Lucents Pte Ltd invoices a container to Amoka -> Amoka goods receipt (purchase).
--   The purchase lines now carry the price before GST (GST is claimed back as input tax),
--   so Amoka product cost, cost of sales, profit and corporate tax are not overstated by 9%.
--   Totals, GST input tax (F5 box 5 / 7) and the amount owed to Star Lucents are unchanged.
-- Run once in Supabase SQL Editor (after 47).
-- =====================================================================

create or replace function invoice_container_to_company(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s companies%rowtype; b companies%rowtype; v_cust bigint; v_sup bigint; v_lines jsonb := '[]'::jsonb; l jsonb;
  v_margin numeric := coalesce(nullif(p->>'margin_pct','')::numeric, 0); v_price numeric; v_sale sales_docs%rowtype; v_grn purchase_docs%rowtype;
  v_buyer_loc bigint; v_intake stock_intakes%rowtype;
begin
  perform assert_can('sales_invoice');
  perform assert_can('purchase');
  select * into s from companies where id = (p->>'seller_company_id')::bigint;
  select * into b from companies where id = (p->>'buyer_company_id')::bigint;
  if s.id is null or b.id is null or s.id = b.id then raise exception 'Choose the selling and the buying company'; end if;
  if s.default_location_id is null then raise exception '% has no warehouse location', s.name; end if;
  v_buyer_loc := coalesce(nullif(p->>'buyer_location_id','')::bigint, b.default_location_id);
  if v_buyer_loc is null then raise exception '% has no warehouse location', b.name; end if;
  if nullif(p->>'intake_id','') is not null then
    select * into v_intake from stock_intakes where id = (p->>'intake_id')::bigint for update;
    if v_intake.sold_invoice_id is not null and exists (select 1 from sales_docs where id = v_intake.sold_invoice_id and status <> 'VOID') then
      raise exception 'This container is already invoiced';
    end if;
  end if;
  -- buyer as customer of the seller, seller as supplier of the buyer
  select id into v_cust from customers where code = b.code;
  if v_cust is null then
    insert into customers (code, name, address, phone, tax_reg_no) values (b.code, b.name, b.address, b.phone, b.gst_reg_no) returning id into v_cust;
  end if;
  select id into v_sup from suppliers where code = s.code;
  if v_sup is null then
    insert into suppliers (code, name, address, phone, tax_reg_no) values (s.code, s.name, s.address, s.phone, s.gst_reg_no) returning id into v_sup;
  end if;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    continue when coalesce((l->>'qty')::numeric, 0) <= 0;
    v_price := round(coalesce((l->>'cost')::numeric, 0) * (1 + v_margin / 100), 2);
    v_lines := v_lines || jsonb_build_object('product_id', l->'product_id', 'qty', (l->>'qty')::numeric, 'price', v_price);
    if coalesce((l->>'cost')::numeric, 0) > 0 then update products set import_cost = (l->>'cost')::numeric where id = (l->>'product_id')::bigint; end if;
  end loop;
  if jsonb_array_length(v_lines) = 0 then raise exception 'Nothing to invoice'; end if;
  v_sale := create_sales_doc(jsonb_build_object('type', 'INVOICE', 'customer_id', v_cust, 'location_id', s.default_location_id,
              'doc_date', coalesce(nullif(p->>'invoice_date',''), now()::text), 'ref_no', v_intake.intake_no,
              'notes', coalesce(nullif(p->>'notes',''), 'Container ' || coalesce(v_intake.container_no, v_intake.intake_no, '')), 'lines', v_lines), false, null);
  v_grn := create_purchase_doc(jsonb_build_object('type', 'GRN', 'supplier_id', v_sup, 'location_id', v_buyer_loc, 'ref_no', v_sale.doc_no,
              'doc_date', v_sale.doc_date, 'notes', 'From ' || s.name || ' invoice ' || v_sale.doc_no, 'update_cost', true,
              'lines', (select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'qty', x.qty,
                         'price', round(x.line_total * (case when (select sum(line_total) from sales_lines where doc_id = v_sale.id) > 0
                                    then v_sale.subtotal / (select sum(line_total) from sales_lines where doc_id = v_sale.id) else 1 end) / x.qty, 4)))
                        from sales_lines x where x.doc_id = v_sale.id)));
  -- the buyer owes exactly the seller's invoice total
  update purchase_docs set subtotal = v_sale.subtotal, tax = v_sale.tax, total = v_sale.total, linked_sale_id = v_sale.id
   where id = v_grn.id returning * into v_grn;
  update sales_docs set linked_purchase_id = v_grn.id where id = v_sale.id returning * into v_sale;
  if v_intake.id is not null then update stock_intakes set sold_invoice_id = v_sale.id where id = v_intake.id; end if;
  return jsonb_build_object('sale', to_jsonb(v_sale), 'grn', to_jsonb(v_grn));
end $$;


notify pgrst, 'reload schema';

-- =====================================================================
-- India (Madurai warehouse) stock adjustment.
--   + lines add stock at the item's last purchase rate (a hidden inward, no GST)
--   - lines take stock out, oldest purchase first (a hidden release)
-- Adjustments are kept out of the purchase / release lists, GST registers and supplier balances.
-- =====================================================================

insert into doc_sequences (key, prefix) values ('IND_ADJ', 'IA') on conflict (key) do nothing;

create table if not exists india_adjustments (
  id          bigint generated always as identity primary key,
  doc_no      text not null unique,
  adj_date    date not null default current_date,
  reason      text not null,
  notes       text,
  value_in    numeric(16,2) not null default 0,
  value_out   numeric(16,2) not null default 0,
  created_by  uuid references profiles(id) default auth.uid(),
  created_by_name text,
  created_at  timestamptz not null default now()
);
alter table india_purchases add column if not exists adjustment_id bigint references india_adjustments(id) on delete cascade;
alter table india_releases  add column if not exists adjustment_id bigint references india_adjustments(id) on delete cascade;
create index if not exists india_purchases_adj_idx on india_purchases (adjustment_id) where adjustment_id is not null;
create index if not exists india_releases_adj_idx on india_releases (adjustment_id) where adjustment_id is not null;

alter table india_adjustments enable row level security;
drop policy if exists "india_read" on india_adjustments;
create policy "india_read" on india_adjustments for select to authenticated using (india_can_read());
grant select on india_adjustments to authenticated;

-- Release internals: optional fixed doc_no (used by adjustments), otherwise the next IR number.
create or replace function india_release_internal(p jsonb) returns india_releases
language plpgsql security definer set search_path = public as $$
declare
  v india_releases%rowtype; l jsonb; i int := 0; v_line bigint; v_need numeric; v_take numeric; v_avail numeric; v_val numeric;
  b record; it india_items%rowtype; v_date date := coalesce(nullif(p->>'release_date','')::date, current_date);
begin
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one item'; end if;
  insert into india_releases (doc_no, release_date, notes)
  values (coalesce(nullif(p->>'doc_no', ''), next_doc_no('IND_REL')), v_date, nullif(trim(p->>'notes'), '')) returning * into v;
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_need := coalesce((l->>'qty')::numeric, 0);
    continue when v_need <= 0;
    select * into it from india_items where id = (l->>'item_id')::bigint;
    if not found then raise exception 'Select the item on every line'; end if;
    select coalesce(sum(remaining_qty), 0) into v_avail
      from india_batches bb join india_purchases pp on pp.id = bb.purchase_id where bb.item_id = it.id and pp.purchase_date <= v_date;
    if v_avail + 0.0005 < v_need then
      raise exception '% — only % % available on % (asked %)', it.name, rtrim(rtrim(round(v_avail, 3)::text, '0'), '.'), it.unit,
        to_char(v_date, 'DD/MM/YYYY'), rtrim(rtrim(round(v_need, 3)::text, '0'), '.');
    end if;
    i := i + 1;
    insert into india_release_lines (release_id, line_no, item_id, qty, remarks) values (v.id, i, it.id, v_need, nullif(trim(l->>'remarks'), '')) returning id into v_line;
    v_val := 0;
    for b in
      select bb.id, bb.remaining_qty, bb.rate from india_batches bb join india_purchases pp on pp.id = bb.purchase_id
       where bb.item_id = it.id and bb.remaining_qty > 0 and pp.purchase_date <= v_date
       order by pp.purchase_date, bb.id for update of bb
    loop
      exit when v_need <= 0;
      v_take := least(v_need, b.remaining_qty);
      update india_batches set remaining_qty = remaining_qty - v_take where id = b.id;
      insert into india_release_alloc (release_line_id, batch_id, qty, rate) values (v_line, b.id, v_take, b.rate);
      v_val := v_val + v_take * b.rate;
      v_need := v_need - v_take;
    end loop;
    update india_release_lines set value = round(v_val, 2) where id = v_line;
  end loop;
  if i = 0 then raise exception 'Enter a quantity for at least one item'; end if;
  update india_releases set value = (select coalesce(sum(value), 0) from india_release_lines where release_id = v.id) where id = v.id returning * into v;
  return v;
end $$;
revoke execute on function india_release_internal(jsonb) from public, anon, authenticated;

-- Releases made by an adjustment are removed with the adjustment.
create or replace function india_delete_release(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if exists (select 1 from india_sales where release_id = p_id) then raise exception 'This stock was released by a sales invoice — cancel the invoice instead.'; end if;
  if exists (select 1 from india_releases where id = p_id and adjustment_id is not null) then raise exception 'This is part of a stock adjustment — delete the adjustment instead.'; end if;
  for r in select item_id from india_release_lines where release_id = p_id loop perform india_assert_item(r.item_id); end loop;
  perform india_unrelease_internal(p_id);
end $$;

/**
 * p: {adj_date, reason, notes, lines:[{item_id, qty (+ adds, - removes), remarks}]}
 */
create or replace function india_save_adjustment(p jsonb) returns india_adjustments
language plpgsql security definer set search_path = public as $$
declare
  v india_adjustments%rowtype; l jsonb; v_q numeric; v_item bigint; v_rate numeric; i int := 0;
  v_pur india_purchases%rowtype; v_rel india_releases%rowtype; v_out jsonb := '[]'::jsonb;
  v_date date := coalesce(nullif(p->>'adj_date','')::date, current_date);
begin
  if nullif(trim(p->>'reason'), '') is null then raise exception 'Select the stock adjustment type'; end if;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    v_q := coalesce(nullif(l->>'qty','')::numeric, 0);
    if v_q <> 0 then perform india_assert_item((l->>'item_id')::bigint); i := i + 1; end if;
  end loop;
  if i = 0 then raise exception 'Enter the adjust quantity for at least one item'; end if;

  insert into india_adjustments (doc_no, adj_date, reason, notes, created_by_name)
  values (next_doc_no('IND_ADJ'), v_date, trim(p->>'reason'), nullif(trim(p->>'notes'), ''),
          (select full_name from profiles where id = auth.uid()))
  returning * into v;

  i := 0;
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_q := coalesce(nullif(l->>'qty','')::numeric, 0);
    v_item := (l->>'item_id')::bigint;
    if v_q > 0 then
      if v_pur.id is null then
        insert into india_purchases (doc_no, purchase_date, bill_date, supplier, notes, itc_eligible, adjustment_id)
        values (v.doc_no || '+', v_date, v_date, 'Stock adjustment: ' || v.reason, v.notes, false, v.id)
        returning * into v_pur;
      end if;
      -- value at the last purchase rate on or before the date (else the item's purchase price)
      select b.rate into v_rate from india_batches b join india_purchases pp on pp.id = b.purchase_id
       where b.item_id = v_item and pp.purchase_date <= v_date and pp.adjustment_id is null
       order by pp.purchase_date desc, b.id desc limit 1;
      v_rate := round(coalesce(v_rate, (select purchase_price from india_items where id = v_item), 0), 4);
      i := i + 1;
      insert into india_batches (purchase_id, line_no, item_id, qty, rate, value, gst_rate, gst_amount, total, remaining_qty)
      values (v_pur.id, i, v_item, v_q, v_rate, round(v_q * v_rate, 2), 0, 0, round(v_q * v_rate, 2), v_q);
    elsif v_q < 0 then
      v_out := v_out || jsonb_build_object('item_id', v_item, 'qty', -v_q, 'remarks', l->>'remarks');
    end if;
  end loop;
  if v_pur.id is not null then
    update india_purchases set value = (select coalesce(sum(value), 0) from india_batches where purchase_id = v_pur.id),
                               total = (select coalesce(sum(total), 0) from india_batches where purchase_id = v_pur.id)
     where id = v_pur.id returning * into v_pur;
  end if;
  if jsonb_array_length(v_out) > 0 then
    v_rel := india_release_internal(jsonb_build_object('doc_no', v.doc_no || '-', 'release_date', v_date,
               'notes', 'Stock adjustment: ' || v.reason, 'lines', v_out));
    update india_releases set adjustment_id = v.id where id = v_rel.id;
  end if;
  update india_adjustments set value_in = coalesce(v_pur.value, 0), value_out = coalesce(v_rel.value, 0) where id = v.id returning * into v;
  return v;
end $$;

create or replace function india_delete_adjustment(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select b.item_id from india_batches b join india_purchases pp on pp.id = b.purchase_id where pp.adjustment_id = p_id
           union select rl.item_id from india_release_lines rl join india_releases rr on rr.id = rl.release_id where rr.adjustment_id = p_id loop
    perform india_assert_item(r.item_id);
  end loop;
  -- give back what this adjustment took out
  for r in select id from india_releases where adjustment_id = p_id loop perform india_unrelease_internal(r.id); end loop;
  if exists (select 1 from india_batches b join india_purchases pp on pp.id = b.purchase_id join india_release_alloc a on a.batch_id = b.id
             where pp.adjustment_id = p_id) then
    raise exception 'Stock added by this adjustment has already been released. Delete those releases first.';
  end if;
  delete from india_purchases where adjustment_id = p_id;
  delete from india_adjustments where id = p_id;
end $$;
revoke execute on function india_save_adjustment(jsonb) from public, anon;
revoke execute on function india_delete_adjustment(bigint) from public, anon;
grant execute on function india_save_adjustment(jsonb) to authenticated;
grant execute on function india_delete_adjustment(bigint) to authenticated;

-- Hidden adjustment inwards cannot be deleted from the purchase screen.
create or replace function india_delete_purchase(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v india_purchases%rowtype; b record;
begin
  select * into v from india_purchases where id = p_id;
  if not found then return; end if;
  if v.adjustment_id is not null then raise exception 'This is part of a stock adjustment — delete the adjustment instead.'; end if;
  perform gst_assert_open(coalesce(v.bill_date, v.purchase_date));
  for b in select item_id from india_batches where purchase_id = p_id loop perform india_assert_item(b.item_id); end loop;
  if exists (select 1 from india_batches bb join india_release_alloc a on a.batch_id = bb.id where bb.purchase_id = p_id) then
    raise exception 'Stock from this purchase has already been released. Delete those releases first.';
  end if;
  delete from india_purchases where id = p_id;
end $$;

-- Ledger: adjustments shown as ADJ_IN / ADJ_OUT with the reason.
create or replace function india_stock_ledger(p_item bigint, p_from date, p_to date)
returns table (seq bigint, tx_date date, doc_no text, kind text, party text, qty_in numeric, qty_out numeric, rate numeric, value numeric, balance numeric)
language sql stable security definer set search_path = public as $$
  with mv as (
    select pp.purchase_date as d, pp.doc_no, case when pp.adjustment_id is null then 'IN' else 'ADJ_IN' end::text as kind,
           case when pp.adjustment_id is null then concat_ws(' · ', pp.supplier, 'Bill ' || pp.bill_no) else pp.supplier end as party,
           b.qty as qin, 0::numeric as qout, b.rate, b.value, pp.created_at as ts
    from india_batches b join india_purchases pp on pp.id = b.purchase_id where b.item_id = p_item
    union all
    select r.release_date, r.doc_no, case when r.adjustment_id is null then 'OUT' else 'ADJ_OUT' end, coalesce(rl.remarks, r.notes), 0, rl.qty,
           case when rl.qty > 0 then round(rl.value / rl.qty, 4) end, rl.value, r.created_at
    from india_release_lines rl join india_releases r on r.id = rl.release_id where rl.item_id = p_item
  ), opening as (select coalesce(sum(qin - qout), 0) as bal from mv where d < p_from)
  select * from (
    select 0::bigint, null::date, 'OPENING', 'OPENING', null, null::numeric, null::numeric, null::numeric, null::numeric, (select bal from opening)
    where india_can_read()
    union all
    select row_number() over (order by d, ts, doc_no), d, doc_no, kind, party, qin, qout, rate, value,
           (select bal from opening) + sum(qin - qout) over (order by d, ts, doc_no)
    from mv where d between p_from and p_to and india_can_read()
  ) x order by 1
$$;

-- =====================================================================
-- "Forgot password" without email: the user sends a request from the login screen,
-- an administrator sets a new password in User Master (admin-users function, action set_password).
-- The answer never tells whether the email has an account.
-- =====================================================================

create table if not exists password_reset_requests (
  id          bigint generated always as identity primary key,
  email       text not null,
  user_id     uuid references auth.users(id) on delete cascade,
  note        text,
  app         text,
  status      text not null default 'OPEN' check (status in ('OPEN','DONE','DISMISSED')),
  created_at  timestamptz not null default now(),
  done_at     timestamptz,
  done_by     uuid references profiles(id)
);
create index if not exists password_reset_requests_open_idx on password_reset_requests (status, created_at desc);

alter table password_reset_requests enable row level security;
drop policy if exists "prr_read" on password_reset_requests;
create policy "prr_read" on password_reset_requests for select to authenticated using (can('users'));
drop policy if exists "prr_update" on password_reset_requests;
create policy "prr_update" on password_reset_requests for update to authenticated using (can('users')) with check (can('users'));
grant select, update on password_reset_requests to authenticated;

create or replace function request_password_reset(p_email text, p_note text default null, p_app text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_email text := lower(trim(coalesce(p_email, ''))); v_uid uuid;
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter your login email'; end if;
  -- quiet limits against abuse: 3 per email per day, 100 per hour in total
  if (select count(*) from password_reset_requests where email = v_email and created_at > now() - interval '1 day') >= 3 then return; end if;
  if (select count(*) from password_reset_requests where created_at > now() - interval '1 hour') >= 100 then return; end if;
  select id into v_uid from auth.users where lower(email) = v_email;
  if v_uid is null then return; end if;   -- unknown email: say nothing
  if exists (select 1 from password_reset_requests where user_id = v_uid and status = 'OPEN') then
    update password_reset_requests set note = coalesce(nullif(trim(p_note), ''), note), created_at = now()
     where user_id = v_uid and status = 'OPEN';
    return;
  end if;
  insert into password_reset_requests (email, user_id, note, app)
  values (v_email, v_uid, nullif(left(trim(coalesce(p_note, '')), 300), ''), left(p_app, 20));
end $$;
revoke execute on function request_password_reset(text, text, text) from public;
grant execute on function request_password_reset(text, text, text) to anon, authenticated;

-- =====================================================================
-- Shipping Instruction (draft bill of lading) — sent to the shipping line after the
-- export vessel sails from India. Filled from the export invoice; vessel / voyage,
-- container no, seal no, net and gross weight are typed in.
-- =====================================================================

insert into doc_sequences (key, prefix) values ('SHIP_INS', 'SHI') on conflict (key) do nothing;

create table if not exists shipping_instructions (
  id                 bigint generated always as identity primary key,
  doc_no             text not null unique,
  si_date            date not null default current_date,
  export_invoice_id  bigint references export_invoices(id) on delete set null,
  invoice_no         text,
  shipper            text,
  consignee          text,
  notify_party       text,
  bl_no              text,
  place_of_receipt   text,
  place_of_delivery  text,
  vessel_voyage      text,
  port_of_loading    text,
  port_of_discharge  text,
  final_destination  text,
  marks              text,           -- empty = container no / seal no from the container list
  description        text,           -- packages & description of goods
  measurement        text default 'CBM',
  movement           text default 'FCL / FCL',
  freight            text default 'FREIGHT PREPAID',
  package_kind       text default 'BOX',
  containers         jsonb not null default '[]'::jsonb,   -- [{container_no, size, seal_no, packages, gross_kg, net_kg}]
  notes              text,
  created_by         uuid references profiles(id) default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists shipping_instructions_date_idx on shipping_instructions (si_date desc);

alter table shipping_instructions enable row level security;
drop policy if exists "si_read" on shipping_instructions;
create policy "si_read" on shipping_instructions for select to authenticated using (can('export_invoice'));
drop policy if exists "si_insert" on shipping_instructions;
create policy "si_insert" on shipping_instructions for insert to authenticated with check (can('export_invoice'));
drop policy if exists "si_update" on shipping_instructions;
create policy "si_update" on shipping_instructions for update to authenticated using (can('export_invoice')) with check (can('export_invoice'));
drop policy if exists "si_delete" on shipping_instructions;
create policy "si_delete" on shipping_instructions for delete to authenticated using (can('export_invoice'));
grant select, insert, update, delete on shipping_instructions to authenticated;

-- Number on insert (SHI-000001 …) and keep updated_at.
create or replace function trg_shipping_instruction() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(new.doc_no, '') = '' then new.doc_no := next_doc_no('SHIP_INS'); end if;
  else
    new.doc_no := old.doc_no;
    new.updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists shipping_instruction_biu on shipping_instructions;
create trigger shipping_instruction_biu before insert or update on shipping_instructions
  for each row execute function trg_shipping_instruction();
revoke execute on function trg_shipping_instruction() from public, anon, authenticated;

-- =====================================================================
-- LOA (authorisation letter) — Star Lucents Pte Ltd asks the carrier to release an import
-- consignment to its authorised hauler. Carriers and haulers typed once are remembered
-- (loa_parties) and offered in the drop-down next time.
-- =====================================================================

insert into doc_sequences (key, prefix) values ('LOA', 'LOA') on conflict (key) do nothing;

create table if not exists loa_letters (
  id             bigint generated always as identity primary key,
  doc_no         text not null unique,
  company_id     bigint not null references companies(id),
  letter_date    date not null default current_date,
  carrier        text not null,
  attn           text default 'Import department.',
  subject        text default 'AUTHORISATION LETTER',
  vessel_voyage  text not null,
  bl_no          text,
  container_no   text not null,      -- one or more (new line / comma separated)
  hauler_name    text not null,
  hauler_uen     text,
  body           text,               -- empty = standard release sentence
  created_by     uuid references profiles(id) default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists loa_letters_date_idx on loa_letters (company_id, letter_date desc);

create table if not exists loa_parties (
  id        bigint generated always as identity primary key,
  kind      text not null check (kind in ('CARRIER','HAULER')),
  name      text not null,
  uen       text,
  last_used timestamptz not null default now()
);
create unique index if not exists loa_parties_uk on loa_parties (kind, upper(name));

insert into role_permissions (area, role) values ('loa', 'ADMIN'), ('loa', 'ACCOUNTS'), ('loa', 'FINANCE') on conflict do nothing;

alter table loa_letters enable row level security;
alter table loa_parties enable row level security;
drop policy if exists "loa_read" on loa_letters;
create policy "loa_read" on loa_letters for select to authenticated using (can('loa'));
drop policy if exists "loa_insert" on loa_letters;
create policy "loa_insert" on loa_letters for insert to authenticated with check (can('loa'));
drop policy if exists "loa_update" on loa_letters;
create policy "loa_update" on loa_letters for update to authenticated using (can('loa')) with check (can('loa'));
drop policy if exists "loa_delete" on loa_letters;
create policy "loa_delete" on loa_letters for delete to authenticated using (can('loa'));
grant select, insert, update, delete on loa_letters to authenticated;
drop policy if exists "loa_parties_read" on loa_parties;
create policy "loa_parties_read" on loa_parties for select to authenticated using (can('loa'));
drop policy if exists "loa_parties_delete" on loa_parties;
create policy "loa_parties_delete" on loa_parties for delete to authenticated using (can('loa'));
grant select, delete on loa_parties to authenticated;

-- Number on insert, keep updated_at, and remember the carrier and hauler for the drop-downs.
create or replace function trg_loa_letter() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(new.doc_no, '') = '' then new.doc_no := next_doc_no('LOA'); end if;
  else
    new.doc_no := old.doc_no;
    new.updated_at := now();
  end if;
  new.carrier := trim(new.carrier);
  new.hauler_name := trim(new.hauler_name);
  new.hauler_uen := nullif(trim(coalesce(new.hauler_uen, '')), '');
  insert into loa_parties (kind, name) values ('CARRIER', new.carrier)
    on conflict (kind, upper(name)) do update set last_used = now();
  insert into loa_parties (kind, name, uen) values ('HAULER', new.hauler_name, new.hauler_uen)
    on conflict (kind, upper(name)) do update set uen = coalesce(excluded.uen, loa_parties.uen), last_used = now();
  return new;
end $$;
drop trigger if exists loa_letter_biu on loa_letters;
create trigger loa_letter_biu before insert or update on loa_letters for each row execute function trg_loa_letter();
revoke execute on function trg_loa_letter() from public, anon, authenticated;

-- 53: Star Lucents Pte Ltd invoices numbered GRSTINV26-00001, GRSTINV26-00002, ...
-- Only the prefix changes; the running number continues. Invoices already issued keep their numbers.
insert into doc_sequences (key, prefix)
select c.code || ':INVOICE', 'GRSTINV' from companies c where c.code = 'SLPTE'
on conflict (key) do update set prefix = 'GRSTINV';

-- 54: Clear warehouse names
update locations set name = 'Madurai Warehouse'         where code = 'WH';
update locations set name = 'SG AMOKA WAREHOUSE'        where code = 'MAIN';
update locations set name = 'SG STAR LUCENTS WAREHOUSE' where code = 'SLWH';

-- 55: Forgot password for a user without an email on file: they enter their email,
-- the admin approves it in User Master (email saved to the login, reset link sent).
alter table password_reset_requests add column if not exists new_email text;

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

-- 57: Switch single menus on/off per role (Roles & Menu Access).
-- A permission (e.g. "Reports") opens a group of menus; a row here hides one of those menus for the role.
create table if not exists role_menu_hidden (
  role  text not null,
  path  text not null,
  primary key (role, path)
);
alter table role_menu_hidden enable row level security;
drop policy if exists "rmh_read" on role_menu_hidden;
create policy "rmh_read" on role_menu_hidden for select to authenticated using (true);
drop policy if exists "rmh_write" on role_menu_hidden;
create policy "rmh_write" on role_menu_hidden for all to authenticated using (can('users')) with check (can('users'));
grant select, insert, update, delete on role_menu_hidden to authenticated;

-- 58: Which side a location belongs to: SG (Singapore) or IN (India / Madurai).
-- A user whose ticked locations are all in India sees only the India side (menus, Star Lucents logo, India home).
alter table locations add column if not exists country text not null default 'SG';
alter table locations drop constraint if exists locations_country_check;
alter table locations add constraint locations_country_check check (country in ('SG', 'IN'));
update locations set country = 'IN' where code = 'WH';

-- 59: Salesmen see ALL sales documents and receipts (any salesman's), so receive payment,
-- sales return and statement work across salesmen. Editing someone else's document is still blocked
-- (update_sales_doc). "My orders" / "My receipts" / home figures filter to the salesman in the app.
-- Location access (SQL 56) still applies through the restrictive "loc_access" policies.
drop policy if exists "read_active" on sales_docs;
create policy "read_active" on sales_docs for select to authenticated using (is_active_user());
drop policy if exists "read_active" on receipts;
create policy "read_active" on receipts for select to authenticated using (is_active_user());

-- 60: Sales app "see all salesmen": home figures, All orders / receipts and the salesman report.
insert into role_permissions (area, role) values ('sales_team', 'ADMIN'), ('sales_team', 'MANAGER')
on conflict do nothing;

-- 61: Customer receipts always carry the date they were entered: a new receipt gets today's date and time,
-- and editing a receipt never changes its date (no back-dated or future-dated receipts from any screen).
create or replace function trg_receipt_date_today() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.receipt_date := now();
  elsif new.receipt_date is distinct from old.receipt_date then
    new.receipt_date := old.receipt_date;
  end if;
  return new;
end $$;
drop trigger if exists receipts_date_today on receipts;
create trigger receipts_date_today before insert or update on receipts
  for each row execute function trg_receipt_date_today();

-- 62: PDFs sent on WhatsApp as a link (invoice / receipt / statement).
-- Private bucket: the customer opens the file only through the time-limited signed link in the message.
-- Each staff member uploads into their own folder (<user id>/...).
insert into storage.buckets (id, name, public) values ('shared-pdfs', 'shared-pdfs', false)
on conflict (id) do update set public = false;

drop policy if exists "shared pdfs: upload own" on storage.objects;
create policy "shared pdfs: upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'shared-pdfs' and (storage.foldername(name))[1] = auth.uid()::text and is_active_user());
drop policy if exists "shared pdfs: read own" on storage.objects;
create policy "shared pdfs: read own" on storage.objects for select to authenticated
  using (bucket_id = 'shared-pdfs' and (storage.foldername(name))[1] = auth.uid()::text);

-- 63: customers get a postal code; shop / customer names are always stored in capital letters.
-- (Contact person, phone, address and postal code are required on the entry forms. They are not
-- enforced in the database because group-company invoices create customer rows automatically.)
alter table customers add column if not exists postal_code text;

create or replace function customers_name_upper() returns trigger language plpgsql as $$
begin
  new.name := upper(trim(new.name));
  return new;
end $$;

drop trigger if exists customers_name_upper on customers;
create trigger customers_name_upper before insert or update of name on customers
  for each row execute function customers_name_upper();

update customers set name = upper(trim(name)) where name is distinct from upper(trim(name));

-- 64: sales returns are numbered RDINV26-00001 (easy to tell apart from invoices),
-- and the customer statement lists each return straight under the invoice it was made against.
update doc_sequences set prefix = 'RDINV', next_no = 1
 where key = 'RETURN' and prefix <> 'RDINV';
insert into doc_sequences (key, prefix, next_no) values ('RETURN', 'RDINV', 1) on conflict (key) do nothing;

drop function if exists customer_statement(bigint, date, date, bigint);
create function customer_statement(p_customer bigint, p_from date, p_to date, p_company bigint default null)
returns table (tx_date timestamptz, doc_no text, kind text, debit numeric, credit numeric, balance numeric, against text)
language sql stable security definer set search_path = public as $$
  with opening as (
    select coalesce(sum(case when type = 'INVOICE' then total else -total end), 0)
         - coalesce((select sum(amount) from receipts where customer_id = p_customer and status = 'ACTIVE' and receipt_date::date < p_from and (p_company is null or company_id = p_company)), 0) as bal
    from sales_docs where customer_id = p_customer and type in ('INVOICE','RETURN') and status <> 'VOID' and doc_date::date < p_from and (p_company is null or company_id = p_company)
  ), tx as (
    select d.doc_date as tx_date, d.doc_no, d.type as kind,
           case when d.type = 'INVOICE' then d.total else 0 end as debit,
           case when d.type = 'RETURN' then d.total else 0 end as credit,
           s.doc_no as against,
           -- a return sorts right after its invoice (when that invoice is in the period)
           case when s.id is not null and s.doc_date::date >= p_from then s.doc_date else d.doc_date end as k_date,
           case when s.id is not null and s.doc_date::date >= p_from then s.doc_no else d.doc_no end as k_no,
           case when d.type = 'RETURN' then 1 else 0 end as k_sub
    from sales_docs d
    left join sales_docs s on s.id = d.source_id and d.type = 'RETURN' and s.type = 'INVOICE'
    where d.customer_id = p_customer and d.type in ('INVOICE','RETURN') and d.status <> 'VOID'
      and d.doc_date::date between p_from and p_to and (p_company is null or d.company_id = p_company)
    union all
    select receipt_date, receipt_no, 'RECEIPT', 0, amount, null, receipt_date, receipt_no, 0 from receipts
    where customer_id = p_customer and status = 'ACTIVE' and receipt_date::date between p_from and p_to and (p_company is null or company_id = p_company)
  )
  select null::timestamptz, 'OPENING', 'OPENING', null::numeric, null::numeric, bal, null::text from opening where is_active_user()
  union all
  select * from (
    select tx_date, doc_no, kind, debit, credit,
           (select bal from opening) + sum(debit - credit) over (order by k_date, k_no, k_sub, tx_date, doc_no),
           against
    from tx where is_active_user()
    order by k_date, k_no, k_sub, tx_date, doc_no
  ) t
$$;
revoke execute on function customer_statement(bigint, date, date, bigint) from public, anon;
grant execute on function customer_statement(bigint, date, date, bigint) to authenticated;

notify pgrst, 'reload schema';

-- 65: security hardening. Logged-out visitors (the public "anon" key) get no direct access to any table
-- or internal function. Row level security already blocked them; this removes the default grants too.
-- Logged-in users keep their rights (explicit grants below), and the login / forgot-password Edge
-- Function uses the service role, so nothing in the apps changes.
grant execute on function calc_doc, gst_assert_open, india_assert_item, loc_ok, request_password_reset, sg_money_acc to authenticated, service_role;
revoke execute on function calc_doc, gst_assert_open, india_assert_item, loc_ok, sg_money_acc from public, anon;
revoke execute on function request_password_reset from public, anon, authenticated;
grant execute on function request_password_reset to service_role;

revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- Tables / functions created later: no anon access by default either.
do $$ begin
  begin alter default privileges for role supabase_admin in schema public revoke all on tables from anon; exception when others then null; end;
  begin alter default privileges for role postgres in schema public revoke all on tables from anon; exception when others then null; end;
  begin alter default privileges for role supabase_admin in schema public revoke all on sequences from anon; exception when others then null; end;
  begin alter default privileges for role postgres in schema public revoke all on sequences from anon; exception when others then null; end;
end $$;

notify pgrst, 'reload schema';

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

-- 67: Mobile User Roles — sales app features that can be switched on / off per user group.
-- Every group that can use the sales app today gets all of them, so nothing changes until the admin unticks.
insert into role_permissions (role, area)
select r.role, a.area
  from (select distinct role from role_permissions where area = 'mobile_app') r
  cross join (values ('m_catalog'), ('m_customers'), ('m_edit_price'), ('m_statement'), ('m_expense'), ('m_fuel'),
                     ('m_stock_all'), ('m_dashboard'), ('m_print'), ('m_whatsapp')) a(area)
on conflict do nothing;
-- Sales order from the app (sales_order) for groups that can invoice from the app
insert into role_permissions (role, area)
select distinct role, 'sales_order' from role_permissions where area = 'mobile_app'
on conflict do nothing;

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

-- 69: Category and sub category names always in CAPITAL LETTERS.
create or replace function categories_name_upper()
returns trigger language plpgsql set search_path = public as $$
begin
  new.name := upper(trim(new.name));
  return new;
end $$;

drop trigger if exists categories_name_upper on categories;
create trigger categories_name_upper before insert or update of name on categories
  for each row execute function categories_name_upper();

update categories set name = upper(trim(name)) where name is distinct from upper(trim(name));

-- 70: Sales app catalog: show all products (with and without stock) or only products with stock at the salesman's location.
alter table settings add column if not exists sales_stock_only boolean not null default false;

-- 71: Display order of categories and sub categories (sales app, POS, dropdowns). Lower number shows first.
alter table categories add column if not exists sort_order int;
update categories c set sort_order = x.n * 10
  from (select id, row_number() over (partition by parent_id order by name) as n from categories) x
 where x.id = c.id and c.sort_order is null;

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

-- 73: Credit terms from the Terms master. A term has credit days AND a credit limit (money).
--     Each customer picks a term; its days and limit are copied to the customer, which the existing
--     invoice check uses (overdue invoices -> blocked; outstanding + new invoice over the limit -> blocked).
--     Changing a term in the master updates every customer on that term.
alter table terms add column if not exists credit_limit numeric(14,2) not null default 0;
alter table customers add column if not exists term_id bigint references terms(id);

-- existing customers: every days + limit combination gets a term (no customer value is lost)
insert into terms (code, name, days, credit_limit)
select distinct
       case when c.terms_days = 0 then 'COD' else c.terms_days || 'D' end || case when c.credit_limit > 0 then '-' || trim(to_char(c.credit_limit, 'FM999999990')) else '' end,
       case when c.terms_days = 0 then 'CASH / BILL TO BILL' else c.terms_days || ' DAYS' end || case when c.credit_limit > 0 then ' · LIMIT $' || trim(to_char(c.credit_limit, 'FM999,999,990')) else '' end,
       c.terms_days, c.credit_limit
  from customers c
 where not exists (select 1 from terms t where t.days = c.terms_days and t.credit_limit = c.credit_limit)
on conflict (code) do nothing;
update customers c set term_id = (select t.id from terms t where t.days = c.terms_days and t.credit_limit = c.credit_limit order by t.is_active desc, t.id limit 1)
 where c.term_id is null;

-- picking a term fills the customer's days and limit
create or replace function customers_apply_term()
returns trigger language plpgsql set search_path = public as $$
begin
  -- new customer without a term (e.g. added by a salesman in the app): cash term
  if tg_op = 'INSERT' and new.term_id is null then
    select t.id into new.term_id from terms t where t.days = coalesce(new.terms_days, 0) and t.credit_limit = coalesce(new.credit_limit, 0) and t.is_active order by t.id limit 1;
  end if;
  if new.term_id is not null and (tg_op = 'INSERT' or new.term_id is distinct from old.term_id) then
    select t.days, t.credit_limit into new.terms_days, new.credit_limit from terms t where t.id = new.term_id;
  end if;
  return new;
end $$;
drop trigger if exists customers_apply_term on customers;
create trigger customers_apply_term before insert or update of term_id on customers
  for each row execute function customers_apply_term();

-- changing a term updates its customers
create or replace function terms_push_to_customers()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.days is distinct from old.days or new.credit_limit is distinct from old.credit_limit then
    update customers set terms_days = new.days, credit_limit = new.credit_limit where term_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists terms_push_to_customers on terms;
create trigger terms_push_to_customers after update on terms
  for each row execute function terms_push_to_customers();

-- 74: Bill to Bill (0 credit days): only ONE unpaid invoice at a time — the customer pays it before the next invoice.
--     Credit days 7 / 14 / 21 / 30 / 60 / 90 / 100: new invoices allowed until an invoice passes its due date
--     (and while within the credit limit, if the term has one). Users with "Override credit limit" can still invoice.
update terms set name = 'BILL TO BILL' where days = 0 and credit_limit = 0;
insert into terms (code, name, days, credit_limit) values
  ('7D', '7 DAYS', 7, 0), ('14D', '14 DAYS', 14, 0), ('21D', '21 DAYS', 21, 0), ('30D', '30 DAYS', 30, 0),
  ('60D', '60 DAYS', 60, 0), ('90D', '90 DAYS', 90, 0), ('100D', '100 DAYS', 100, 0)
on conflict (code) do update set name = excluded.name;

create or replace function customer_credit_status(p_customer bigint, p_new_amount numeric default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c customers%rowtype;
  v_today date := (now() at time zone 'Asia/Singapore')::date;
  v_out numeric;
  v_over numeric; v_cnt int; v_oldest date;
  v_open numeric; v_open_cnt int; v_open_no text;
  v_reason text; v_msg text;
begin
  if not is_active_user() then raise exception 'Not allowed'; end if;
  select * into c from customers where id = p_customer;
  if not found then raise exception 'Customer not found'; end if;

  v_out := coalesce(customer_outstanding(p_customer), 0);
  select coalesce(sum(total - paid - credited), 0), count(*), min(coalesce(due_date, doc_date::date))
    into v_over, v_cnt, v_oldest
    from sales_docs
   where customer_id = p_customer and type = 'INVOICE' and status <> 'VOID'
     and total - paid - credited > 0.004
     and coalesce(due_date, (doc_date at time zone 'Asia/Singapore')::date) < v_today;
  select coalesce(sum(total - paid - credited), 0), count(*), min(doc_no)
    into v_open, v_open_cnt, v_open_no
    from sales_docs
   where customer_id = p_customer and type = 'INVOICE' and status <> 'VOID' and total - paid - credited > 0.004;

  if coalesce(c.terms_days, 0) = 0 and v_open > 0.004 then
    v_reason := 'BILL_TO_BILL';
    v_msg := format('%s is on Bill to Bill: invoice %s ($%s) is not paid yet. Collect the payment before creating a new invoice.',
                    c.name, v_open_no, to_char(v_open, 'FM999,999,990.00'));
  elsif v_over > 0.004 then
    v_reason := 'OVERDUE';
    v_msg := format('%s has %s overdue invoice(s) totalling $%s (oldest due %s). Credit term of %s days is over — collect the payment before creating a new invoice.',
                    c.name, v_cnt, to_char(v_over, 'FM999,999,990.00'), to_char(v_oldest, 'DD/MM/YYYY'), c.terms_days);
  elsif c.credit_limit > 0 and v_out + coalesce(p_new_amount, 0) > c.credit_limit + 0.004 then
    v_reason := 'LIMIT';
    v_msg := format('%s has reached the credit limit. Outstanding $%s + this invoice $%s is more than the limit $%s. Collect the payment for further process.',
                    c.name, to_char(v_out, 'FM999,999,990.00'), to_char(coalesce(p_new_amount, 0), 'FM999,999,990.00'),
                    to_char(c.credit_limit, 'FM999,999,990.00'));
  end if;

  return jsonb_build_object(
    'outstanding', v_out,
    'credit_limit', c.credit_limit,
    'available', case when c.credit_limit > 0 then greatest(c.credit_limit - v_out, 0) end,
    'overdue_amount', v_over,
    'overdue_count', v_cnt,
    'oldest_due', v_oldest,
    'terms_days', c.terms_days,
    'blocked', v_reason is not null,
    'reason', v_reason,
    'message', v_msg);
end $$;
revoke execute on function customer_credit_status(bigint, numeric) from public, anon;
grant execute on function customer_credit_status(bigint, numeric) to authenticated;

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

-- 76: Automatic code = first letter of the name + creation number of that list (3 digits), e.g. A001, B002, A003.
--     Used when the code is left empty; existing codes never change.
create or replace function auto_code()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_letter text; v_n bigint;
begin
  if tg_op = 'UPDATE' and coalesce(trim(new.code), '') = '' then new.code := old.code; return new; end if;
  if coalesce(trim(new.code), '') <> '' then new.code := upper(trim(new.code)); return new; end if;
  v_letter := coalesce(substring(upper(coalesce(new.name, '')) from '[A-Z0-9]'), 'X');
  execute format('select coalesce(max(substring(code from %L)::bigint), 0) from %I where code ~ %L',
                 '^[A-Z0-9]([0-9]{3,})$', tg_table_name, '^[A-Z0-9][0-9]{3,}$') into v_n;
  new.code := v_letter || lpad((v_n + 1)::text, 3, '0');
  return new;
end $$;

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

-- 78: Names in CAPITAL LETTERS for all master lists (customers and categories already were).
--     Products: first letter of every word in capitals (the rest kept as typed, e.g. "mango juice 1L" -> "Mango Juice 1L").
create or replace function name_upper()
returns trigger language plpgsql set search_path = public as $$
begin
  new.name := upper(trim(new.name));
  return new;
end $$;

create or replace function name_word_caps()
returns trigger language plpgsql set search_path = public as $$
begin
  new.name := (select string_agg(upper(left(w, 1)) || substr(w, 2), ' ' order by i)
                 from regexp_split_to_table(regexp_replace(trim(new.name), '\s+', ' ', 'g'), ' ') with ordinality as x(w, i));
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['suppliers', 'customer_groups', 'terms', 'banks', 'paymodes', 'taxes', 'areas', 'bins', 'brands',
                           'uoms', 'locations', 'vehicles', 'currencies', 'india_customers', 'india_suppliers', 'india_bank_accounts'] loop
    execute format('drop trigger if exists %I on %I', t || '_name_upper', t);
    execute format('create trigger %I before insert or update of name on %I for each row execute function name_upper()', t || '_name_upper', t);
    execute format('update %I set name = upper(trim(name)) where name is distinct from upper(trim(name))', t);
  end loop;
end $$;

drop trigger if exists products_name_caps on products;
create trigger products_name_caps before insert or update of name on products for each row execute function name_word_caps();
update products set name = name where name is distinct from
  (select string_agg(upper(left(w, 1)) || substr(w, 2), ' ' order by i)
     from regexp_split_to_table(regexp_replace(trim(name), '\s+', ' ', 'g'), ' ') with ordinality as x(w, i));

-- 79: Day terms and credit limit are separate. A term is days only (Bill to Bill, 7, 14 … days);
--     the credit limit ($) is typed on each customer. Customers keep their current days and limit.
create or replace function customers_apply_term()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' and new.term_id is null then
    select t.id into new.term_id from terms t where t.days = coalesce(new.terms_days, 0) and t.is_active order by t.credit_limit, t.id limit 1;
  end if;
  if new.term_id is not null and (tg_op = 'INSERT' or new.term_id is distinct from old.term_id) then
    select t.days into new.terms_days from terms t where t.id = new.term_id;
  end if;
  return new;
end $$;

create or replace function terms_push_to_customers()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.days is distinct from old.days then
    update customers set terms_days = new.days where term_id = new.id;
  end if;
  return new;
end $$;

-- customers on a "days + limit" term move to the plain days term (their limit stays on the customer)
update customers c set term_id = (select t.id from terms t where t.days = c.terms_days and t.credit_limit = 0 order by t.is_active desc, t.id limit 1)
 where c.term_id in (select id from terms where credit_limit > 0)
   and exists (select 1 from terms t where t.days = c.terms_days and t.credit_limit = 0);
delete from terms t where t.credit_limit > 0 and not exists (select 1 from customers c where c.term_id = t.id);
update terms set credit_limit = 0 where credit_limit <> 0;

-- 80: Automatic code uses the first LETTER of the name ("7 DAYS" -> D…, not 7…). Day terms renumbered in days order.
create or replace function auto_code()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_letter text; v_n bigint;
begin
  if tg_op = 'UPDATE' and coalesce(trim(new.code), '') = '' then new.code := old.code; return new; end if;
  if coalesce(trim(new.code), '') <> '' then new.code := upper(trim(new.code)); return new; end if;
  v_letter := coalesce(substring(upper(coalesce(new.name, '')) from '[A-Z]'), substring(coalesce(new.name, '') from '[0-9]'), 'X');
  execute format('select coalesce(max(substring(code from %L)::bigint), 0) from %I where code ~ %L',
                 '^[A-Z0-9]([0-9]{3,})$', tg_table_name, '^[A-Z0-9][0-9]{3,}$') into v_n;
  new.code := v_letter || lpad((v_n + 1)::text, 3, '0');
  return new;
end $$;

update terms set code = '~' || id;
update terms t set code = coalesce(substring(upper(t.name) from '[A-Z]'), 'T') || lpad(r.n::text, 3, '0')
  from (select id, row_number() over (order by days, id) as n from terms) r where r.id = t.id;

-- 81: Dashboard also shows this year's sales (year, year_count) — admin dashboard + admin view in the sales app.
create or replace function dashboard_summary(p_location bigint DEFAULT NULL::bigint, p_company bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_today date := current_date;
  v_week date := date_trunc('week', current_date)::date;
  v_month date := date_trunc('month', current_date)::date;
  v_year date := date_trunc('year', current_date)::date;
begin
  if not is_active_user() then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'sales', (select jsonb_build_object(
        'today', coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_today), 0),
        'week',  coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_week), 0),
        'month', coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_month), 0),
        'today_count', count(*) filter (where doc_date >= v_today and type = 'INVOICE'),
        'month_count', count(*) filter (where doc_date >= v_month and type = 'INVOICE'),
        'year',  coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_year), 0),
        'year_count', count(*) filter (where doc_date >= v_year and type = 'INVOICE'))
      from sales_docs where type in ('INVOICE','RETURN') and status <> 'VOID' and doc_date >= least(v_week, v_month, v_year)
        and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)),
    'purchase_month', (select coalesce(sum(total), 0) from purchase_docs
        where type = 'GRN' and status <> 'VOID' and doc_date >= v_month and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)),
    'receivable', (select jsonb_build_object(
        'total', coalesce(sum(total - paid - credited), 0),
        'overdue', coalesce(sum(total - paid - credited) filter (where due_date < v_today), 0))
      from sales_docs where type = 'INVOICE' and status <> 'VOID' and total - paid - credited > 0
        and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)),
    'payable', (select coalesce(sum(total - paid - credited), 0) from purchase_docs
        where type = 'GRN' and status <> 'VOID' and total - paid - credited > 0 and (p_company is null or company_id = p_company)),
    'open_orders', (select count(*) from sales_docs where type = 'ORDER' and status = 'OPEN'
        and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)),
    'low_stock', (select coalesce(jsonb_agg(x), '[]') from (
        select p.id, p.code, p.name, p.min_stock, coalesce(sum(s.qty), 0) as qty
        from products p left join stocks s on s.product_id = p.id and (p_location is null or s.location_id = p_location)
          and (p_company is null or s.location_id in (select id from locations where company_id = p_company))
        where p.is_active and p.track_stock
        group by p.id having coalesce(sum(s.qty), 0) <= p.min_stock
        order by coalesce(sum(s.qty), 0) - p.min_stock limit 10) x),
    'sales_by_day', (select coalesce(jsonb_agg(jsonb_build_object('date', d::date, 'total', coalesce(t.total, 0)) order by d), '[]')
        from generate_series(v_today - 29, v_today, interval '1 day') d
        left join (select doc_date::date as day, sum(total) as total from sales_docs
                    where type = 'INVOICE' and status <> 'VOID' and doc_date >= v_today - 29
                      and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)
                    group by 1) t on t.day = d::date),
    'top_products', (select coalesce(jsonb_agg(x), '[]') from (
        select l.product_id, max(l.description) as name, sum(l.qty) as qty, sum(l.line_total) as amount
        from sales_lines l join sales_docs d on d.id = l.doc_id
        where d.type = 'INVOICE' and d.status <> 'VOID' and d.doc_date >= v_month
          and (p_location is null or d.location_id = p_location) and (p_company is null or d.company_id = p_company)
        group by l.product_id order by sum(l.line_total) desc limit 8) x),
    'top_salesmen', (select coalesce(jsonb_agg(x), '[]') from (
        select pr.full_name as name, count(*) as count, sum(d.total) as amount
        from sales_docs d join profiles pr on pr.id = d.user_id
        where d.type = 'INVOICE' and d.status <> 'VOID' and d.doc_date >= v_month and (p_company is null or d.company_id = p_company)
        group by pr.full_name order by sum(d.total) desc limit 8) x)
  );
end $function$;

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

-- 83: "My Rewards" in the sales app only for ADMIN for now. Turn it on for salesmen later in
--     Security -> Mobile User Roles -> "My Rewards (targets & points)".
delete from role_permissions where area = 'm_rewards' and upper(role) <> 'ADMIN';
insert into role_permissions (role, area) values ('ADMIN', 'm_rewards') on conflict do nothing;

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

-- 85: Dashboard money only for users with sales access; store keeper / prices hidden get low stock only.
create or replace function dashboard_summary(p_location bigint DEFAULT NULL::bigint, p_company bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_today date := current_date;
  v_week date := date_trunc('week', current_date)::date;
  v_month date := date_trunc('month', current_date)::date;
  v_year date := date_trunc('year', current_date)::date;
begin
  if not is_active_user() then raise exception 'Not allowed'; end if;
  -- no sales access (or prices hidden, e.g. store keeper): stock only, no money
  if not (upper(coalesce((select role from profiles where id = auth.uid()), '')) = 'ADMIN'
          or ((can('sales_invoice') or can('sales_order') or can('sales_quote') or can('receipts') or can('reports') or can('pos') or can('mobile_app') or can('sg_accounts') or can('sg_invoices'))
              and not can('hide_prices'))) then
    return jsonb_build_object(
    'low_stock', (select coalesce(jsonb_agg(x), '[]') from (
        select p.id, p.code, p.name, p.min_stock, coalesce(sum(s.qty), 0) as qty
        from products p left join stocks s on s.product_id = p.id and (p_location is null or s.location_id = p_location)
          and (p_company is null or s.location_id in (select id from locations where company_id = p_company))
        where p.is_active and p.track_stock
        group by p.id having coalesce(sum(s.qty), 0) <= p.min_stock
        order by coalesce(sum(s.qty), 0) - p.min_stock limit 10) x));
  end if;
  return jsonb_build_object(
    'sales', (select jsonb_build_object(
        'today', coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_today), 0),
        'week',  coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_week), 0),
        'month', coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_month), 0),
        'today_count', count(*) filter (where doc_date >= v_today and type = 'INVOICE'),
        'month_count', count(*) filter (where doc_date >= v_month and type = 'INVOICE'),
        'year',  coalesce(sum(case when type='INVOICE' then total else -total end) filter (where doc_date >= v_year), 0),
        'year_count', count(*) filter (where doc_date >= v_year and type = 'INVOICE'))
      from sales_docs where type in ('INVOICE','RETURN') and status <> 'VOID' and doc_date >= least(v_week, v_month, v_year)
        and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)),
    'purchase_month', (select coalesce(sum(total), 0) from purchase_docs
        where type = 'GRN' and status <> 'VOID' and doc_date >= v_month and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)),
    'receivable', (select jsonb_build_object(
        'total', coalesce(sum(total - paid - credited), 0),
        'overdue', coalesce(sum(total - paid - credited) filter (where due_date < v_today), 0))
      from sales_docs where type = 'INVOICE' and status <> 'VOID' and total - paid - credited > 0
        and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)),
    'payable', (select coalesce(sum(total - paid - credited), 0) from purchase_docs
        where type = 'GRN' and status <> 'VOID' and total - paid - credited > 0 and (p_company is null or company_id = p_company)),
    'open_orders', (select count(*) from sales_docs where type = 'ORDER' and status = 'OPEN'
        and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)),
    'low_stock', (select coalesce(jsonb_agg(x), '[]') from (
        select p.id, p.code, p.name, p.min_stock, coalesce(sum(s.qty), 0) as qty
        from products p left join stocks s on s.product_id = p.id and (p_location is null or s.location_id = p_location)
          and (p_company is null or s.location_id in (select id from locations where company_id = p_company))
        where p.is_active and p.track_stock
        group by p.id having coalesce(sum(s.qty), 0) <= p.min_stock
        order by coalesce(sum(s.qty), 0) - p.min_stock limit 10) x),
    'sales_by_day', (select coalesce(jsonb_agg(jsonb_build_object('date', d::date, 'total', coalesce(t.total, 0)) order by d), '[]')
        from generate_series(v_today - 29, v_today, interval '1 day') d
        left join (select doc_date::date as day, sum(total) as total from sales_docs
                    where type = 'INVOICE' and status <> 'VOID' and doc_date >= v_today - 29
                      and (p_location is null or location_id = p_location) and (p_company is null or company_id = p_company)
                    group by 1) t on t.day = d::date),
    'top_products', (select coalesce(jsonb_agg(x), '[]') from (
        select l.product_id, max(l.description) as name, sum(l.qty) as qty, sum(l.line_total) as amount
        from sales_lines l join sales_docs d on d.id = l.doc_id
        where d.type = 'INVOICE' and d.status <> 'VOID' and d.doc_date >= v_month
          and (p_location is null or d.location_id = p_location) and (p_company is null or d.company_id = p_company)
        group by l.product_id order by sum(l.line_total) desc limit 8) x),
    'top_salesmen', (select coalesce(jsonb_agg(x), '[]') from (
        select pr.full_name as name, count(*) as count, sum(d.total) as amount
        from sales_docs d join profiles pr on pr.id = d.user_id
        where d.type = 'INVOICE' and d.status <> 'VOID' and d.doc_date >= v_month and (p_company is null or d.company_id = p_company)
        group by pr.full_name order by sum(d.total) desc limit 8) x)
  );
end $function$;

notify pgrst, 'reload schema';
-- 86: Edit India inward (purchase) and outward (release) — products, stickers and packing covers.
--  Inward is changed in place, so stock already released from it stays linked:
--    * quantity can't go below what has already been released from that line;
--    * a line that was (partly) released can't be removed or changed to another item;
--    * a new price updates the cost of releases already made from that line.
--  Outward is put back into stock and released again (oldest purchase first), keeping its doc no.

create or replace function india_edit_purchase(p jsonb) returns india_purchases
language plpgsql security definer set search_path = public as $$
declare
  v india_purchases%rowtype; b india_batches%rowtype; l jsonb; i int := 0;
  v_qty numeric; v_rate numeric; v_val numeric; v_used numeric; v_item bigint; v_bid bigint; v_split boolean;
  v_c numeric; v_s numeric; v_g numeric; v_ca numeric; v_sa numeric; v_ga numeric;
  v_sup india_suppliers%rowtype; v_bill date; v_date date; v_keep bigint[];
begin
  if not (can('india_stock') or can('india_packing')) then raise exception 'You do not have permission for inward' using errcode = '42501'; end if;
  select * into v from india_purchases where id = (p->>'id')::bigint for update;
  if v.id is null then raise exception 'This inward no longer exists'; end if;
  if v.adjustment_id is not null then raise exception 'This is part of a stock adjustment — edit the adjustment instead.'; end if;
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one item'; end if;
  perform gst_assert_open(coalesce(v.bill_date, v.purchase_date));
  v_date := coalesce(nullif(p->>'purchase_date','')::date, v.purchase_date);
  v_bill := coalesce(nullif(p->>'bill_date','')::date, case when v.bill_date = v.purchase_date then v_date else v.bill_date end, v_date);
  perform gst_assert_open(v_bill);
  if exists (select 1 from india_batches bb join india_release_alloc a on a.batch_id = bb.id join india_release_lines rl on rl.id = a.release_line_id
              join india_releases r on r.id = rl.release_id where bb.purchase_id = v.id and r.release_date < v_date) then
    raise exception 'Stock from this inward was already released before %. Keep the date on or before the first release.', to_char(v_date, 'DD/MM/YYYY');
  end if;
  if nullif(p->>'supplier_id','') is not null then select * into v_sup from india_suppliers where id = (p->>'supplier_id')::bigint; end if;

  update india_purchases set purchase_date = v_date, bill_date = v_bill, supplier_id = v_sup.id,
    supplier = case when p ? 'supplier' or p ? 'supplier_id' then coalesce(v_sup.name, nullif(trim(p->>'supplier'), '')) else supplier end,
    bill_no = case when p ? 'bill_no' then nullif(trim(p->>'bill_no'), '') else bill_no end,
    notes = case when p ? 'notes' then nullif(trim(p->>'notes'), '') else notes end,
    itc_eligible = coalesce((p->>'itc_eligible')::boolean, itc_eligible)
  where id = v.id;

  -- lines left out of the edit are removed (only if nothing was released from them)
  select coalesce(array_agg((x->>'batch_id')::bigint), '{}') into v_keep from jsonb_array_elements(p->'lines') x where nullif(x->>'batch_id','') is not null;
  for b in select * from india_batches where purchase_id = v.id and not (id = any(v_keep)) loop
    perform india_assert_item(b.item_id);
    if b.remaining_qty < b.qty or exists (select 1 from india_release_alloc where batch_id = b.id) then
      raise exception '% — % already released from this line, it cannot be removed', (select name from india_items where id = b.item_id), b.qty - b.remaining_qty;
    end if;
    delete from india_batches where id = b.id;
  end loop;

  for l in select * from jsonb_array_elements(p->'lines') loop
    v_qty := coalesce((l->>'qty')::numeric, 0);
    v_bid := nullif(l->>'batch_id','')::bigint;
    if v_qty <= 0 then
      if v_bid is not null then raise exception 'Enter the quantity on every line (or remove the line)'; end if;
      continue;
    end if;
    v_item := (l->>'item_id')::bigint;
    perform india_assert_item(v_item);
    i := i + 1;
    if nullif(l->>'rate', '') is null and nullif(l->>'value', '') is not null then
      v_val := round((l->>'value')::numeric, 2); v_rate := round(v_val / v_qty, 4);
    else
      v_rate := round(coalesce(nullif(l->>'rate', '')::numeric, 0), 4); v_val := round(v_qty * v_rate, 2);
    end if;
    v_split := l ? 'cgst_rate' or l ? 'sgst_rate' or l ? 'igst_rate';
    if v_split then
      v_c := coalesce(nullif(l->>'cgst_rate', '')::numeric, 0); v_s := coalesce(nullif(l->>'sgst_rate', '')::numeric, 0); v_g := coalesce(nullif(l->>'igst_rate', '')::numeric, 0);
    else
      v_c := coalesce(nullif(l->>'gst_rate', '')::numeric, 0) / 2; v_s := v_c; v_g := 0;
    end if;
    v_ca := round(v_val * v_c / 100, 2); v_sa := round(v_val * v_s / 100, 2); v_ga := round(v_val * v_g / 100, 2);

    if v_bid is not null then
      select * into b from india_batches where id = v_bid and purchase_id = v.id for update;
      if b.id is null then raise exception 'A line of this inward was changed by someone else — reload and try again'; end if;
      perform india_assert_item(b.item_id);
      v_used := b.qty - b.remaining_qty;
      if b.item_id <> v_item and v_used > 0 then
        raise exception '% — stock from this line was already released, the item cannot be changed', (select name from india_items where id = b.item_id);
      end if;
      if v_qty + 0.0005 < v_used then
        raise exception '% — % already released, the quantity cannot be less than that', (select name from india_items where id = b.item_id), rtrim(rtrim(round(v_used, 3)::text, '0'), '.');
      end if;
      update india_batches set line_no = i, item_id = v_item, qty = v_qty, rate = v_rate, value = v_val, remaining_qty = v_qty - v_used,
        gst_rate = v_c + v_s + v_g, gst_amount = v_ca + v_sa + v_ga, total = v_val + v_ca + v_sa + v_ga,
        cgst_rate = v_c, sgst_rate = v_s, igst_rate = v_g, cgst_amount = v_ca, sgst_amount = v_sa, igst_amount = v_ga
      where id = b.id;
      if b.rate is distinct from v_rate and v_used > 0 then   -- cost of releases already made from this line
        update india_release_alloc set rate = v_rate where batch_id = b.id;
        update india_release_lines rl set value = round((select coalesce(sum(a.qty * a.rate), 0) from india_release_alloc a where a.release_line_id = rl.id), 2)
          where rl.id in (select release_line_id from india_release_alloc where batch_id = b.id);
        update india_releases r set value = (select coalesce(sum(value), 0) from india_release_lines where release_id = r.id)
          where r.id in (select rl.release_id from india_release_lines rl join india_release_alloc a on a.release_line_id = rl.id where a.batch_id = b.id);
      end if;
    else
      insert into india_batches (purchase_id, line_no, item_id, qty, rate, value, gst_rate, gst_amount, total, remaining_qty,
                                 cgst_rate, sgst_rate, igst_rate, cgst_amount, sgst_amount, igst_amount)
      values (v.id, i, v_item, v_qty, v_rate, v_val, v_c + v_s + v_g, v_ca + v_sa + v_ga, v_val + v_ca + v_sa + v_ga, v_qty,
              v_c, v_s, v_g, v_ca, v_sa, v_ga);
    end if;
    if v_rate > 0 and v_split then
      update india_items set purchase_price = v_rate, purchase_cgst = v_c, purchase_sgst = v_s, purchase_igst = v_g, gst_rate = v_c + v_s + v_g where id = v_item;
    elsif v_rate > 0 then
      update india_items set purchase_price = v_rate where id = v_item;
    end if;
  end loop;
  if i = 0 then raise exception 'Enter a quantity for at least one item'; end if;
  update india_purchases set
    value       = (select coalesce(sum(value), 0) from india_batches where purchase_id = v.id),
    cgst_amount = (select coalesce(sum(cgst_amount), 0) from india_batches where purchase_id = v.id),
    sgst_amount = (select coalesce(sum(sgst_amount), 0) from india_batches where purchase_id = v.id),
    igst_amount = (select coalesce(sum(igst_amount), 0) from india_batches where purchase_id = v.id),
    gst_amount  = (select coalesce(sum(gst_amount), 0) from india_batches where purchase_id = v.id),
    total       = (select coalesce(sum(total), 0) from india_batches where purchase_id = v.id)
  where id = v.id returning * into v;
  return v;
end $$;

create or replace function india_edit_release(p jsonb) returns india_releases
language plpgsql security definer set search_path = public as $$
declare o india_releases%rowtype; v india_releases%rowtype; r record; l jsonb;
begin
  select * into o from india_releases where id = (p->>'id')::bigint for update;
  if o.id is null then raise exception 'This outward no longer exists'; end if;
  if exists (select 1 from india_sales where release_id = o.id) then raise exception 'This stock was released by a sales invoice — change the invoice instead.'; end if;
  if o.adjustment_id is not null then raise exception 'This is part of a stock adjustment — edit the adjustment instead.'; end if;
  for r in select item_id from india_release_lines where release_id = o.id loop perform india_assert_item(r.item_id); end loop;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    if coalesce((l->>'qty')::numeric, 0) > 0 then perform india_assert_item((l->>'item_id')::bigint); end if;
  end loop;
  perform india_unrelease_internal(o.id);                                   -- stock back
  v := india_release_internal((p - 'id') || jsonb_build_object('doc_no', o.doc_no));  -- release again (FIFO), same doc no
  update india_releases set created_by = o.created_by, created_at = o.created_at where id = v.id returning * into v;
  return v;
end $$;

do $$
declare f text;
begin
  foreach f in array array['india_edit_purchase(jsonb)', 'india_edit_release(jsonb)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
-- 87: Sticker pcs on the commercial invoice -> one Sticker Outward per invoice (kept in tally automatically).
--  Invoice lines (jsonb) may carry  sticker_id + stk_pcs  (not printed).
--  india_sync_invoice_stickers(invoice) puts the invoice's earlier sticker outward back into stock and
--  releases the stickers again for the invoice date, keeping the same outward doc no.
--  Deleting the invoice puts its stickers back. Such outwards are changed from the invoice, not by hand.

alter table india_releases add column if not exists export_invoice_id bigint references export_invoices(id) on delete set null;
create index if not exists india_releases_export_invoice_idx on india_releases (export_invoice_id);

create or replace function india_sync_invoice_stickers(p_invoice bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare inv export_invoices%rowtype; v india_releases%rowtype; v_doc text; r record; v_lines jsonb;
begin
  if not (can('export_invoice') or can('india_packing')) then raise exception 'You do not have permission for invoices' using errcode = '42501'; end if;
  select * into inv from export_invoices where id = p_invoice;
  if inv.id is null then raise exception 'Invoice not found'; end if;
  -- earlier outward for this invoice: back to stock (keep its number)
  for r in select id, doc_no from india_releases where export_invoice_id = inv.id order by id loop
    v_doc := coalesce(v_doc, r.doc_no);
    perform india_unrelease_internal(r.id);
  end loop;
  select jsonb_agg(jsonb_build_object('item_id', sid, 'qty', q, 'remarks', 'Invoice ' || inv.invoice_no)) into v_lines
    from (select (l->>'sticker_id')::bigint sid, sum(coalesce(nullif(l->>'stk_pcs','')::numeric, 0)) q
            from jsonb_array_elements(coalesce(inv.lines, '[]'::jsonb)) l
           where nullif(l->>'sticker_id','') is not null and coalesce(nullif(l->>'stk_pcs','')::numeric, 0) > 0
           group by 1) x;
  if v_lines is null then return jsonb_build_object('doc_no', null, 'pcs', 0); end if;
  if exists (select 1 from jsonb_array_elements(v_lines) x join india_items i on i.id = (x->>'item_id')::bigint where i.category <> 'STICKER')
     or exists (select 1 from jsonb_array_elements(v_lines) x where not exists (select 1 from india_items i where i.id = (x->>'item_id')::bigint)) then
    raise exception 'Choose a sticker on every line with sticker pcs';
  end if;
  v := india_release_internal(jsonb_build_object('release_date', inv.invoice_date, 'doc_no', v_doc,
         'notes', 'Sticker outward for invoice ' || inv.invoice_no, 'lines', v_lines));
  update india_releases set export_invoice_id = inv.id where id = v.id returning * into v;
  return jsonb_build_object('doc_no', v.doc_no, 'id', v.id, 'pcs', (select coalesce(sum(qty), 0) from india_release_lines where release_id = v.id));
end $$;

-- Invoice deleted: its stickers go back into stock.
create or replace function india_invoice_stickers_back() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select id from india_releases where export_invoice_id = old.id loop perform india_unrelease_internal(r.id); end loop;
  return old;
end $$;
drop trigger if exists export_invoice_stickers_back on export_invoices;
create trigger export_invoice_stickers_back before delete on export_invoices for each row execute function india_invoice_stickers_back();

-- Outwards made from an invoice are changed from the invoice.
create or replace function india_delete_release(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_inv text;
begin
  if exists (select 1 from india_sales where release_id = p_id) then raise exception 'This stock was released by a sales invoice — cancel the invoice instead.'; end if;
  if exists (select 1 from india_releases where id = p_id and adjustment_id is not null) then raise exception 'This is part of a stock adjustment — delete the adjustment instead.'; end if;
  select e.invoice_no into v_inv from india_releases x join export_invoices e on e.id = x.export_invoice_id where x.id = p_id;
  if v_inv is not null then raise exception 'This sticker outward comes from invoice % — change the sticker pcs on that invoice instead.', v_inv; end if;
  for r in select item_id from india_release_lines where release_id = p_id loop perform india_assert_item(r.item_id); end loop;
  perform india_unrelease_internal(p_id);
end $$;

create or replace function india_edit_release(p jsonb) returns india_releases
language plpgsql security definer set search_path = public as $$
declare o india_releases%rowtype; v india_releases%rowtype; r record; l jsonb; v_inv text;
begin
  select * into o from india_releases where id = (p->>'id')::bigint for update;
  if o.id is null then raise exception 'This outward no longer exists'; end if;
  if exists (select 1 from india_sales where release_id = o.id) then raise exception 'This stock was released by a sales invoice — change the invoice instead.'; end if;
  if o.adjustment_id is not null then raise exception 'This is part of a stock adjustment — edit the adjustment instead.'; end if;
  select invoice_no into v_inv from export_invoices where id = o.export_invoice_id;
  if v_inv is not null then raise exception 'This sticker outward comes from invoice % — change the sticker pcs on that invoice instead.', v_inv; end if;
  for r in select item_id from india_release_lines where release_id = o.id loop perform india_assert_item(r.item_id); end loop;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    if coalesce((l->>'qty')::numeric, 0) > 0 then perform india_assert_item((l->>'item_id')::bigint); end if;
  end loop;
  perform india_unrelease_internal(o.id);
  v := india_release_internal((p - 'id') || jsonb_build_object('doc_no', o.doc_no));
  update india_releases set created_by = o.created_by, created_at = o.created_at where id = v.id returning * into v;
  return v;
end $$;

revoke execute on function india_sync_invoice_stickers(bigint) from public, anon;
grant execute on function india_sync_invoice_stickers(bigint) to authenticated;
revoke execute on function india_invoice_stickers_back() from public, anon, authenticated;

notify pgrst, 'reload schema';

-- 88: One product list from India to Singapore
--  * India Products master = the Sales (SG) products: every product gets an India goods item (linked by product_id),
--    kept in step when products are added / renamed. India keeps its own HSN, GST %, purchase price, min stock.
--  * Commercial invoice "Product pcs": saving makes ONE outward for the invoice with the India product pieces
--    (as much as is in India stock — the rest is reported short) and the stickers.
--  * "Send to SG Star Lucents": the invoice becomes a submitted Stock Intake (SG products, pcs, cost per pc in SGD).
--  * Approving that intake also books the import of goods bill (+ optional import GST permit) in Finance.
--  * Container invoice to Amoka: transfer % per product, remembered on the product (products.transfer_pct).

-- ---------------------------------------------------------------- product link
alter table india_items add column if not exists product_id bigint references products(id) on delete set null;
create unique index if not exists india_items_product_uidx on india_items (product_id) where product_id is not null;
alter table products add column if not exists transfer_pct numeric(7,3);
alter table stock_intakes add column if not exists export_invoice_id bigint references export_invoices(id) on delete set null;
alter table stock_intakes add column if not exists bill_id bigint references sg_bills(id) on delete set null;
alter table stock_intake_lines add column if not exists unit_cost numeric(14,4);   -- SGD per unit (from the commercial invoice)

create or replace function india_link_product(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare p products%rowtype; v_code text;
begin
  select * into p from products where id = p_id;
  if p.id is null then return; end if;
  if exists (select 1 from india_items where product_id = p.id) then
    update india_items set name = p.name, is_active = p.is_active where product_id = p.id and (name is distinct from p.name or is_active is distinct from p.is_active);
    return;
  end if;
  v_code := p.code;
  if exists (select 1 from india_items where code = v_code) then v_code := 'SG-' || p.code; end if;
  insert into india_items (code, name, unit, category, is_active, gst_rate, min_stock, product_id)
  values (v_code, p.name, 'PCS', 'GOODS', p.is_active, 0, 0, p.id);
end $$;
revoke execute on function india_link_product(bigint) from public, anon, authenticated;

create or replace function trg_products_india_link() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform india_link_product(new.id);
  return new;
end $$;
drop trigger if exists products_india_link on products;
create trigger products_india_link after insert or update of name, is_active on products for each row execute function trg_products_india_link();

do $$ declare r record; begin for r in select id from products order by id loop perform india_link_product(r.id); end loop; end $$;

-- ---------------------------------------------------------------- invoice -> India outward (products + stickers)
create or replace function india_sync_invoice_stickers(p_invoice bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare inv export_invoices%rowtype; v india_releases%rowtype; v_doc text; r record; v_lines jsonb := '[]'::jsonb; v_short jsonb := '[]'::jsonb; v_avail numeric;
begin
  if not (can('export_invoice') or can('india_packing') or can('india_stock')) then raise exception 'You do not have permission for invoices' using errcode = '42501'; end if;
  select * into inv from export_invoices where id = p_invoice;
  if inv.id is null then raise exception 'Invoice not found'; end if;
  for r in select id, doc_no from india_releases where export_invoice_id = inv.id order by id loop
    v_doc := coalesce(v_doc, r.doc_no);
    perform india_unrelease_internal(r.id);
  end loop;
  -- pieces per India item: the product (line product_id = India goods item) and its sticker
  for r in
    select x.item_id, sum(x.q) q, i.name, i.category
      from (select nullif(l->>'product_id','')::bigint item_id, coalesce(nullif(l->>'stk_pcs','')::numeric, 0) q from jsonb_array_elements(coalesce(inv.lines, '[]'::jsonb)) l
            union all
            select nullif(l->>'sticker_id','')::bigint, coalesce(nullif(l->>'stk_pcs','')::numeric, 0) from jsonb_array_elements(coalesce(inv.lines, '[]'::jsonb)) l) x
      join india_items i on i.id = x.item_id
     where x.q > 0
     group by x.item_id, i.name, i.category
  loop
    select coalesce(sum(b.remaining_qty), 0) into v_avail from india_batches b join india_purchases pp on pp.id = b.purchase_id
     where b.item_id = r.item_id and pp.purchase_date <= inv.invoice_date;
    if v_avail + 0.0005 < r.q then v_short := v_short || jsonb_build_object('name', r.name, 'category', r.category, 'asked', r.q, 'available', v_avail); end if;
    if least(r.q, v_avail) > 0 then
      v_lines := v_lines || jsonb_build_object('item_id', r.item_id, 'qty', least(r.q, v_avail), 'remarks', 'Invoice ' || inv.invoice_no);
    end if;
  end loop;
  if jsonb_array_length(v_lines) = 0 then return jsonb_build_object('doc_no', null, 'pcs', 0, 'short', v_short); end if;
  v := india_release_internal(jsonb_build_object('release_date', inv.invoice_date, 'doc_no', v_doc,
         'notes', 'Outward for invoice ' || inv.invoice_no, 'lines', v_lines));
  update india_releases set export_invoice_id = inv.id where id = v.id returning * into v;
  return jsonb_build_object('doc_no', v.doc_no, 'id', v.id, 'short', v_short,
    'pcs', (select coalesce(sum(rl.qty), 0) from india_release_lines rl join india_items i on i.id = rl.item_id where rl.release_id = v.id and i.category = 'GOODS'),
    'stickers', (select coalesce(sum(rl.qty), 0) from india_release_lines rl join india_items i on i.id = rl.item_id where rl.release_id = v.id and i.category = 'STICKER'));
end $$;

-- ---------------------------------------------------------------- invoice -> SG Star Lucents stock intake
--  p: { invoice_id, lines: [{ item_id (India goods item), qty (pcs), amount_sgd }] }
create or replace function send_invoice_to_sg(p jsonb) returns stock_intakes
language plpgsql security definer set search_path = public as $$
declare inv export_invoices%rowtype; v stock_intakes%rowtype; r record; i int := 0;
begin
  if not (can('export_invoice') or can('stock_intake')) then raise exception 'You do not have permission to send invoices' using errcode = '42501'; end if;
  select * into inv from export_invoices where id = (p->>'invoice_id')::bigint;
  if inv.id is null then raise exception 'Invoice not found'; end if;
  select * into v from stock_intakes where export_invoice_id = inv.id order by id desc limit 1;
  if v.id is not null and v.status = 'APPROVED' then raise exception 'Invoice % was already received in Singapore (%)', inv.invoice_no, v.intake_no; end if;
  if v.id is null or v.status = 'REJECTED' then
    insert into stock_intakes (intake_no, status, ready_date, shipment_ref, notes, origin, export_invoice_id, submitted_at)
    values (next_doc_no('INTAKE'), 'SUBMITTED', inv.invoice_date, inv.invoice_no, 'From commercial invoice ' || inv.invoice_no, 'India', inv.id, now())
    returning * into v;
  else
    update stock_intakes set status = 'SUBMITTED', ready_date = inv.invoice_date, shipment_ref = inv.invoice_no, submitted_at = now(), updated_at = now()
     where id = v.id returning * into v;
    delete from stock_intake_lines where intake_id = v.id;
  end if;
  for r in
    select it.product_id pid, sum((x->>'qty')::numeric) q, sum(coalesce((x->>'amount_sgd')::numeric, 0)) amt
      from jsonb_array_elements(coalesce(p->'lines','[]')) x join india_items it on it.id = (x->>'item_id')::bigint
     where it.product_id is not null and coalesce((x->>'qty')::numeric, 0) > 0
     group by it.product_id
  loop
    i := i + 1;
    insert into stock_intake_lines (intake_id, line_no, product_id, qty, unit_cost, remarks)
    values (v.id, i, r.pid, r.q, round(r.amt / r.q, 4), 'Invoice ' || inv.invoice_no);
  end loop;
  if i = 0 then raise exception 'No line has a Sales product and Product pcs — nothing to send'; end if;
  return v;
end $$;

-- Invoice deleted: India outward back to stock; a not-yet-received intake is removed with it.
create or replace function india_invoice_stickers_back() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if exists (select 1 from stock_intakes where export_invoice_id = old.id and status = 'APPROVED') then
    raise exception 'Invoice % was already received in Singapore — it cannot be deleted.', old.invoice_no;
  end if;
  delete from stock_intakes where export_invoice_id = old.id and status <> 'APPROVED';
  for r in select id from india_releases where export_invoice_id = old.id loop perform india_unrelease_internal(r.id); end loop;
  return old;
end $$;

-- ---------------------------------------------------------------- approval: + import bill for invoices from India
create or replace function approve_stock_intake(p_id bigint, p jsonb) returns stock_intakes
language plpgsql security definer set search_path = public as $$
declare
  v stock_intakes%rowtype; l jsonb; r stock_intake_lines%rowtype; v_loc bigint; v_add numeric;
  inv export_invoices%rowtype; v_co bigint; v_val numeric; v_bill sg_bills%rowtype; v_gst numeric;
begin
  perform assert_can('stock_intake_approve');
  select * into v from stock_intakes where id = p_id for update;
  if not found then raise exception 'Intake not found'; end if;
  if v.status <> 'SUBMITTED' then raise exception 'Only submitted intakes can be approved (this one is %)', lower(v.status); end if;
  v_loc := coalesce((p->>'location_id')::bigint, app_location(), (select min(id) from locations));
  if coalesce(trim(p->>'container_no'), '') = '' then raise exception 'Enter the container number'; end if;
  if p->>'arrival_date' is null then raise exception 'Enter the arrival date'; end if;

  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    if l->>'id' is not null then
      update stock_intake_lines set
        received_qty = coalesce((l->>'received_qty')::numeric, qty),
        deduct_qty = coalesce((l->>'deduct_qty')::numeric, 0),
        deduct_reason = nullif(trim(l->>'deduct_reason'), '')
      where id = (l->>'id')::bigint and intake_id = p_id;
    else
      insert into stock_intake_lines (intake_id, line_no, product_id, qty, received_qty, deduct_qty, deduct_reason, remarks)
      values (p_id, 999, (l->>'product_id')::bigint, 0, 0, coalesce((l->>'deduct_qty')::numeric, 0),
              coalesce(nullif(trim(l->>'deduct_reason'), ''), 'Customs sample'), 'Added at approval');
    end if;
  end loop;

  for r in select * from stock_intake_lines where intake_id = p_id order by line_no, id loop
    v_add := coalesce(r.received_qty, r.qty) - r.deduct_qty;
    update stock_intake_lines set added_qty = v_add where id = r.id;
    if v_add <> 0 then
      perform move_stock(r.product_id, v_loc, v_add, 'INTAKE', v.intake_no,
        concat_ws(' · ', 'Container ' || (p->>'container_no'), 'Lot ' || nullif(p->>'lot_no', ''),
                  case when r.deduct_qty > 0 then format('less %s %s', r.deduct_qty, coalesce(r.deduct_reason, 'deducted')) end));
    end if;
    if coalesce(r.unit_cost, 0) > 0 then update products set import_cost = r.unit_cost where id = r.product_id; end if;
  end loop;

  update stock_intakes set status = 'APPROVED', location_id = v_loc, container_no = trim(p->>'container_no'),
         origin = coalesce(nullif(trim(p->>'origin'), ''), origin),
         arrival_date = (p->>'arrival_date')::date, lot_no = nullif(trim(p->>'lot_no'), ''),
         review_note = p->>'review_note', approved_by = auth.uid(), approved_at = now(), updated_at = now()
   where id = p_id returning * into v;

  -- Goods from a commercial invoice: import of goods bill (value as invoiced) + import GST from the permit (optional)
  if v.export_invoice_id is not null and v.bill_id is null then
    select * into inv from export_invoices where id = v.export_invoice_id;
    select company_id into v_co from locations where id = v_loc;
    v_val := round((select coalesce(sum(qty * coalesce(unit_cost, 0)), 0) from stock_intake_lines where intake_id = p_id), 2);
    if v_co is not null and v_val > 0 then
      insert into sg_bills (company_id, bill_no, bill_date, kind, supplier_name, amount, gst_code, notes)
      values (v_co, inv.invoice_no, (p->>'arrival_date')::date, 'IMPORT_GOODS', inv.exporter_name, v_val, 'OP',
              'Commercial invoice ' || inv.invoice_no || ' · container ' || trim(p->>'container_no') || ' · ' || v.intake_no)
      returning * into v_bill;
      update stock_intakes set bill_id = v_bill.id where id = p_id returning * into v;
      v_gst := coalesce(nullif(p->>'import_gst','')::numeric, 0);
      if v_gst > 0 then
        insert into sg_bills (company_id, bill_no, bill_date, kind, supplier_name, amount, gst_code, gst_amount, permit_no, notes)
        values (v_co, nullif(trim(p->>'permit_no'), ''), (p->>'arrival_date')::date, 'IMPORT_GST', 'Singapore Customs',
                coalesce(nullif(p->>'permit_value','')::numeric, v_val), 'IM', v_gst, nullif(trim(p->>'permit_no'), ''),
                'Import GST · invoice ' || inv.invoice_no || ' · ' || v.intake_no);
      end if;
    end if;
  end if;
  return v;
end $$;

-- ---------------------------------------------------------------- container invoice: % per product (remembered)
create or replace function invoice_container_to_company(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s companies%rowtype; b companies%rowtype; v_cust bigint; v_sup bigint; v_lines jsonb := '[]'::jsonb; l jsonb;
  v_margin numeric := coalesce(nullif(p->>'margin_pct','')::numeric, 0); v_pct numeric; v_price numeric; v_sale sales_docs%rowtype; v_grn purchase_docs%rowtype;
  v_buyer_loc bigint; v_intake stock_intakes%rowtype;
begin
  perform assert_can('sales_invoice');
  perform assert_can('purchase');
  select * into s from companies where id = (p->>'seller_company_id')::bigint;
  select * into b from companies where id = (p->>'buyer_company_id')::bigint;
  if s.id is null or b.id is null or s.id = b.id then raise exception 'Choose the selling and the buying company'; end if;
  if s.default_location_id is null then raise exception '% has no warehouse location', s.name; end if;
  v_buyer_loc := coalesce(nullif(p->>'buyer_location_id','')::bigint, b.default_location_id);
  if v_buyer_loc is null then raise exception '% has no warehouse location', b.name; end if;
  if nullif(p->>'intake_id','') is not null then
    select * into v_intake from stock_intakes where id = (p->>'intake_id')::bigint for update;
    if v_intake.sold_invoice_id is not null and exists (select 1 from sales_docs where id = v_intake.sold_invoice_id and status <> 'VOID') then
      raise exception 'This container is already invoiced';
    end if;
  end if;
  select id into v_cust from customers where code = b.code;
  if v_cust is null then
    insert into customers (code, name, address, phone, tax_reg_no) values (b.code, b.name, b.address, b.phone, b.gst_reg_no) returning id into v_cust;
  end if;
  select id into v_sup from suppliers where code = s.code;
  if v_sup is null then
    insert into suppliers (code, name, address, phone, tax_reg_no) values (s.code, s.name, s.address, s.phone, s.gst_reg_no) returning id into v_sup;
  end if;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    continue when coalesce((l->>'qty')::numeric, 0) <= 0;
    v_pct := coalesce(nullif(l->>'pct','')::numeric, v_margin);
    v_price := round(coalesce((l->>'cost')::numeric, 0) * (1 + v_pct / 100), 2);
    v_lines := v_lines || jsonb_build_object('product_id', l->'product_id', 'qty', (l->>'qty')::numeric, 'price', v_price);
    update products set import_cost = case when coalesce((l->>'cost')::numeric, 0) > 0 then (l->>'cost')::numeric else import_cost end,
                        transfer_pct = case when nullif(l->>'pct','') is not null then (l->>'pct')::numeric else transfer_pct end
     where id = (l->>'product_id')::bigint;
  end loop;
  if jsonb_array_length(v_lines) = 0 then raise exception 'Nothing to invoice'; end if;
  v_sale := create_sales_doc(jsonb_build_object('type', 'INVOICE', 'customer_id', v_cust, 'location_id', s.default_location_id,
              'doc_date', coalesce(nullif(p->>'invoice_date',''), now()::text), 'ref_no', v_intake.intake_no,
              'notes', coalesce(nullif(p->>'notes',''), 'Container ' || coalesce(v_intake.container_no, v_intake.intake_no, '')), 'lines', v_lines), false, null);
  v_grn := create_purchase_doc(jsonb_build_object('type', 'GRN', 'supplier_id', v_sup, 'location_id', v_buyer_loc, 'ref_no', v_sale.doc_no,
              'doc_date', v_sale.doc_date, 'notes', 'From ' || s.name || ' invoice ' || v_sale.doc_no, 'update_cost', true,
              'lines', (select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'qty', x.qty,
                         'price', round(x.line_total * (case when (select sum(line_total) from sales_lines where doc_id = v_sale.id) > 0
                                    then v_sale.subtotal / (select sum(line_total) from sales_lines where doc_id = v_sale.id) else 1 end) / x.qty, 4)))
                        from sales_lines x where x.doc_id = v_sale.id)));
  update purchase_docs set subtotal = v_sale.subtotal, tax = v_sale.tax, total = v_sale.total, linked_sale_id = v_sale.id
   where id = v_grn.id returning * into v_grn;
  update sales_docs set linked_purchase_id = v_grn.id where id = v_sale.id returning * into v_sale;
  if v_intake.id is not null then update stock_intakes set sold_invoice_id = v_sale.id where id = v_intake.id; end if;
  return jsonb_build_object('sale', to_jsonb(v_sale), 'grn', to_jsonb(v_grn));
end $$;

revoke execute on function send_invoice_to_sg(jsonb) from public, anon;
grant execute on function send_invoice_to_sg(jsonb) to authenticated;

notify pgrst, 'reload schema';

-- 89: Shipping instruction: shipping bill no + date (required on the screen; printed in the description of goods)
alter table shipping_instructions add column if not exists shipping_bill_no text;
alter table shipping_instructions add column if not exists shipping_bill_date date;
notify pgrst, 'reload schema';
