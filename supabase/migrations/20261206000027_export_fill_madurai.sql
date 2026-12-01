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
