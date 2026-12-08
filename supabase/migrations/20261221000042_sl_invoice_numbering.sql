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
