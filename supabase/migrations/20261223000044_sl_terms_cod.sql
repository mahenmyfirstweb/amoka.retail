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
