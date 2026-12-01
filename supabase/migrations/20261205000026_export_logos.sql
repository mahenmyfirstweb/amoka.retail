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
