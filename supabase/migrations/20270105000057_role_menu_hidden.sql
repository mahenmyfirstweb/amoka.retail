-- 57: Switch single menus on/off per role (Roles & Menu Access).
-- A permission (e.g. "Reports") opens a group of menus; a row here hides one of those menus for the role.
create table if not exists role_menu_hidden (
  role  text not null,
  path  text not null,
  primary key (role, path)
);
alter table role_menu_hidden enable row level security;
drop policy if exists "rmh_read" on role_menu_hidden;
create policy "rmh_read" on role_menu_hidden for select to authenticated using (true);
drop policy if exists "rmh_write" on role_menu_hidden;
create policy "rmh_write" on role_menu_hidden for all to authenticated using (can('users')) with check (can('users'));
grant select, insert, update, delete on role_menu_hidden to authenticated;
