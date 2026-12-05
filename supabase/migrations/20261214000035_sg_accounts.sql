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
