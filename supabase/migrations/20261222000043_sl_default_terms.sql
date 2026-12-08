-- =====================================================================
-- amoka.retail ERP & POS  |  43 - Default payment terms (days) per company for customer invoices
--   Used for new invoice customers and new invoices (each customer can still have its own terms).
-- Run once in Supabase SQL Editor (after 42).
-- =====================================================================

alter table sg_settings add column if not exists default_terms_days int not null default 45 check (default_terms_days >= 0);

notify pgrst, 'reload schema';
