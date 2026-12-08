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
