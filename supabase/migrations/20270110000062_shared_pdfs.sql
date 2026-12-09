-- 62: PDFs sent on WhatsApp as a link (invoice / receipt / statement).
-- Private bucket: the customer opens the file only through the time-limited signed link in the message.
-- Each staff member uploads into their own folder (<user id>/...).
insert into storage.buckets (id, name, public) values ('shared-pdfs', 'shared-pdfs', false)
on conflict (id) do update set public = false;

drop policy if exists "shared pdfs: upload own" on storage.objects;
create policy "shared pdfs: upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'shared-pdfs' and (storage.foldername(name))[1] = auth.uid()::text and is_active_user());
drop policy if exists "shared pdfs: read own" on storage.objects;
create policy "shared pdfs: read own" on storage.objects for select to authenticated
  using (bucket_id = 'shared-pdfs' and (storage.foldername(name))[1] = auth.uid()::text);
