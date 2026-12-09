-- 58: Which side a location belongs to: SG (Singapore) or IN (India / Madurai).
-- A user whose ticked locations are all in India sees only the India side (menus, Star Lucents logo, India home).
alter table locations add column if not exists country text not null default 'SG';
alter table locations drop constraint if exists locations_country_check;
alter table locations add constraint locations_country_check check (country in ('SG', 'IN'));
update locations set country = 'IN' where code = 'WH';
