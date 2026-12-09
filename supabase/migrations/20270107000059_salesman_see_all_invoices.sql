-- 59: Salesmen see ALL sales documents and receipts (any salesman's), so receive payment,
-- sales return and statement work across salesmen. Editing someone else's document is still blocked
-- (update_sales_doc). "My orders" / "My receipts" / home figures filter to the salesman in the app.
-- Location access (SQL 56) still applies through the restrictive "loc_access" policies.
drop policy if exists "read_active" on sales_docs;
create policy "read_active" on sales_docs for select to authenticated using (is_active_user());
drop policy if exists "read_active" on receipts;
create policy "read_active" on receipts for select to authenticated using (is_active_user());
