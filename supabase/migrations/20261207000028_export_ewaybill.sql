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
