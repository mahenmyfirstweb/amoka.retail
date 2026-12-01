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
