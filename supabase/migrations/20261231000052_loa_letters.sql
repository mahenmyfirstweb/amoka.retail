-- =====================================================================
-- LOA (authorisation letter) — Star Lucents Pte Ltd asks the carrier to release an import
-- consignment to its authorised hauler. Carriers and haulers typed once are remembered
-- (loa_parties) and offered in the drop-down next time.
-- =====================================================================

insert into doc_sequences (key, prefix) values ('LOA', 'LOA') on conflict (key) do nothing;

create table if not exists loa_letters (
  id             bigint generated always as identity primary key,
  doc_no         text not null unique,
  company_id     bigint not null references companies(id),
  letter_date    date not null default current_date,
  carrier        text not null,
  attn           text default 'Import department.',
  subject        text default 'AUTHORISATION LETTER',
  vessel_voyage  text not null,
  bl_no          text,
  container_no   text not null,      -- one or more (new line / comma separated)
  hauler_name    text not null,
  hauler_uen     text,
  body           text,               -- empty = standard release sentence
  created_by     uuid references profiles(id) default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists loa_letters_date_idx on loa_letters (company_id, letter_date desc);

create table if not exists loa_parties (
  id        bigint generated always as identity primary key,
  kind      text not null check (kind in ('CARRIER','HAULER')),
  name      text not null,
  uen       text,
  last_used timestamptz not null default now()
);
create unique index if not exists loa_parties_uk on loa_parties (kind, upper(name));

insert into role_permissions (area, role) values ('loa', 'ADMIN'), ('loa', 'ACCOUNTS'), ('loa', 'FINANCE') on conflict do nothing;

alter table loa_letters enable row level security;
alter table loa_parties enable row level security;
drop policy if exists "loa_read" on loa_letters;
create policy "loa_read" on loa_letters for select to authenticated using (can('loa'));
drop policy if exists "loa_insert" on loa_letters;
create policy "loa_insert" on loa_letters for insert to authenticated with check (can('loa'));
drop policy if exists "loa_update" on loa_letters;
create policy "loa_update" on loa_letters for update to authenticated using (can('loa')) with check (can('loa'));
drop policy if exists "loa_delete" on loa_letters;
create policy "loa_delete" on loa_letters for delete to authenticated using (can('loa'));
grant select, insert, update, delete on loa_letters to authenticated;
drop policy if exists "loa_parties_read" on loa_parties;
create policy "loa_parties_read" on loa_parties for select to authenticated using (can('loa'));
drop policy if exists "loa_parties_delete" on loa_parties;
create policy "loa_parties_delete" on loa_parties for delete to authenticated using (can('loa'));
grant select, delete on loa_parties to authenticated;

-- Number on insert, keep updated_at, and remember the carrier and hauler for the drop-downs.
create or replace function trg_loa_letter() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(new.doc_no, '') = '' then new.doc_no := next_doc_no('LOA'); end if;
  else
    new.doc_no := old.doc_no;
    new.updated_at := now();
  end if;
  new.carrier := trim(new.carrier);
  new.hauler_name := trim(new.hauler_name);
  new.hauler_uen := nullif(trim(coalesce(new.hauler_uen, '')), '');
  insert into loa_parties (kind, name) values ('CARRIER', new.carrier)
    on conflict (kind, upper(name)) do update set last_used = now();
  insert into loa_parties (kind, name, uen) values ('HAULER', new.hauler_name, new.hauler_uen)
    on conflict (kind, upper(name)) do update set uen = coalesce(excluded.uen, loa_parties.uen), last_used = now();
  return new;
end $$;
drop trigger if exists loa_letter_biu on loa_letters;
create trigger loa_letter_biu before insert or update on loa_letters for each row execute function trg_loa_letter();
revoke execute on function trg_loa_letter() from public, anon, authenticated;
