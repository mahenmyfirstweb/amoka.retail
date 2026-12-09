-- 60: Sales app "see all salesmen": home figures, All orders / receipts and the salesman report.
insert into role_permissions (area, role) values ('sales_team', 'ADMIN'), ('sales_team', 'MANAGER')
on conflict do nothing;
