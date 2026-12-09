-- 53: Star Lucents Pte Ltd invoices numbered GRSTINV26-00001, GRSTINV26-00002, ...
-- Only the prefix changes; the running number continues. Invoices already issued keep their numbers.
insert into doc_sequences (key, prefix)
select c.code || ':INVOICE', 'GRSTINV' from companies c where c.code = 'SLPTE'
on conflict (key) do update set prefix = 'GRSTINV';
