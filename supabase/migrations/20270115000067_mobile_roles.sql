-- 67: Mobile User Roles — sales app features that can be switched on / off per user group.
-- Every group that can use the sales app today gets all of them, so nothing changes until the admin unticks.
insert into role_permissions (role, area)
select r.role, a.area
  from (select distinct role from role_permissions where area = 'mobile_app') r
  cross join (values ('m_catalog'), ('m_customers'), ('m_edit_price'), ('m_statement'), ('m_expense'), ('m_fuel'),
                     ('m_stock_all'), ('m_dashboard'), ('m_print'), ('m_whatsapp')) a(area)
on conflict do nothing;
-- Sales order from the app (sales_order) for groups that can invoice from the app
insert into role_permissions (role, area)
select distinct role, 'sales_order' from role_permissions where area = 'mobile_app'
on conflict do nothing;
