-- =====================================================================
-- amoka.retail ERP & POS  |  46 - Footer note printed automatically on every customer invoice
--   (contact person, thank-you text ...). Typed in Finance Settings.
-- Run once in Supabase SQL Editor (after 45).
-- =====================================================================

alter table sg_settings add column if not exists inv_footer text;

notify pgrst, 'reload schema';
