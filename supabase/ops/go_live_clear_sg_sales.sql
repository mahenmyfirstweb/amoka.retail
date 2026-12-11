-- GO-LIVE (Jan 2027): clear Singapore TEST sales & receipts + staff logs.  NOT a migration — run by hand, once, after a backup.
--   Cleared : quotes, sales orders, invoices, delivery orders, sales returns, receipts (+ allocations), POS sessions,
--             the accounting entries made automatically from them (Star Lucents/SG journals with source SALE / RETURN / RECEIPT),
--             salesman reward results (locked months) and targets before 2027,
--             expense claims, diesel logs, GPS location history.  Document numbers restart from 1.
--   Kept    : products, customers, customer prices, suppliers, users, all masters & settings, stock quantities and stock history,
--             Star Lucents / India / export data, manual vouchers, reward rules.
--   NOTE    : stock quantities are NOT changed (test invoices already took stock out) — do a stock take / opening stock on 1 Jan.

begin;

-- accounting entries posted automatically from sales / returns / receipts
delete from sg_journal_lines where journal_id in (select id from sg_journals where source in ('SALE', 'RETURN', 'RECEIPT'));
delete from sg_journals where source in ('SALE', 'RETURN', 'RECEIPT');

-- links from other documents to sales invoices
update stock_intakes set sold_invoice_id = null where sold_invoice_id is not null;
update purchase_docs  set linked_sale_id  = null where linked_sale_id  is not null;

-- receipts, POS, sales documents
delete from receipt_allocations;
delete from return_allocations;
delete from receipts;
delete from cash_movements;
delete from cash_sessions;
delete from sales_lines;
update sales_docs set source_id = null where source_id is not null;
delete from sales_docs;

-- salesman rewards: results and test targets before go-live (rules are kept)
delete from reward_payouts where year < 2027;
delete from reward_months;
delete from reward_targets where month < date '2027-01-01';

-- staff logs
delete from fuel_logs;
delete from expense_claims;
delete from device_locations;

-- document numbers start again from 1
update doc_sequences set next_no = 1
 where key in ('QUOTE', 'ORDER', 'INVOICE', 'DELIVERY', 'RETURN', 'RECEIPT', 'CLAIM', 'FUEL');

-- what is left (should all be 0)
select 'sales_docs' t, count(*) from sales_docs union all select 'receipts', count(*) from receipts
union all select 'sg_journals (sales)', count(*) from sg_journals where source in ('SALE', 'RETURN', 'RECEIPT')
union all select 'expense_claims', count(*) from expense_claims union all select 'device_locations', count(*) from device_locations;

commit;
