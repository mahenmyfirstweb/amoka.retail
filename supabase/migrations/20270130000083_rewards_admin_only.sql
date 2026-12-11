-- 83: "My Rewards" in the sales app only for ADMIN for now. Turn it on for salesmen later in
--     Security -> Mobile User Roles -> "My Rewards (targets & points)".
delete from role_permissions where area = 'm_rewards' and upper(role) <> 'ADMIN';
insert into role_permissions (role, area) values ('ADMIN', 'm_rewards') on conflict do nothing;
