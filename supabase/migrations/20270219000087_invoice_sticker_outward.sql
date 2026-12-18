-- 87: Sticker pcs on the commercial invoice -> one Sticker Outward per invoice (kept in tally automatically).
--  Invoice lines (jsonb) may carry  sticker_id + stk_pcs  (not printed).
--  india_sync_invoice_stickers(invoice) puts the invoice's earlier sticker outward back into stock and
--  releases the stickers again for the invoice date, keeping the same outward doc no.
--  Deleting the invoice puts its stickers back. Such outwards are changed from the invoice, not by hand.

alter table india_releases add column if not exists export_invoice_id bigint references export_invoices(id) on delete set null;
create index if not exists india_releases_export_invoice_idx on india_releases (export_invoice_id);

create or replace function india_sync_invoice_stickers(p_invoice bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare inv export_invoices%rowtype; v india_releases%rowtype; v_doc text; r record; v_lines jsonb;
begin
  if not (can('export_invoice') or can('india_packing')) then raise exception 'You do not have permission for invoices' using errcode = '42501'; end if;
  select * into inv from export_invoices where id = p_invoice;
  if inv.id is null then raise exception 'Invoice not found'; end if;
  -- earlier outward for this invoice: back to stock (keep its number)
  for r in select id, doc_no from india_releases where export_invoice_id = inv.id order by id loop
    v_doc := coalesce(v_doc, r.doc_no);
    perform india_unrelease_internal(r.id);
  end loop;
  select jsonb_agg(jsonb_build_object('item_id', sid, 'qty', q, 'remarks', 'Invoice ' || inv.invoice_no)) into v_lines
    from (select (l->>'sticker_id')::bigint sid, sum(coalesce(nullif(l->>'stk_pcs','')::numeric, 0)) q
            from jsonb_array_elements(coalesce(inv.lines, '[]'::jsonb)) l
           where nullif(l->>'sticker_id','') is not null and coalesce(nullif(l->>'stk_pcs','')::numeric, 0) > 0
           group by 1) x;
  if v_lines is null then return jsonb_build_object('doc_no', null, 'pcs', 0); end if;
  if exists (select 1 from jsonb_array_elements(v_lines) x join india_items i on i.id = (x->>'item_id')::bigint where i.category <> 'STICKER')
     or exists (select 1 from jsonb_array_elements(v_lines) x where not exists (select 1 from india_items i where i.id = (x->>'item_id')::bigint)) then
    raise exception 'Choose a sticker on every line with sticker pcs';
  end if;
  v := india_release_internal(jsonb_build_object('release_date', inv.invoice_date, 'doc_no', v_doc,
         'notes', 'Sticker outward for invoice ' || inv.invoice_no, 'lines', v_lines));
  update india_releases set export_invoice_id = inv.id where id = v.id returning * into v;
  return jsonb_build_object('doc_no', v.doc_no, 'id', v.id, 'pcs', (select coalesce(sum(qty), 0) from india_release_lines where release_id = v.id));
end $$;

-- Invoice deleted: its stickers go back into stock.
create or replace function india_invoice_stickers_back() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select id from india_releases where export_invoice_id = old.id loop perform india_unrelease_internal(r.id); end loop;
  return old;
end $$;
drop trigger if exists export_invoice_stickers_back on export_invoices;
create trigger export_invoice_stickers_back before delete on export_invoices for each row execute function india_invoice_stickers_back();

-- Outwards made from an invoice are changed from the invoice.
create or replace function india_delete_release(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_inv text;
begin
  if exists (select 1 from india_sales where release_id = p_id) then raise exception 'This stock was released by a sales invoice — cancel the invoice instead.'; end if;
  if exists (select 1 from india_releases where id = p_id and adjustment_id is not null) then raise exception 'This is part of a stock adjustment — delete the adjustment instead.'; end if;
  select e.invoice_no into v_inv from india_releases x join export_invoices e on e.id = x.export_invoice_id where x.id = p_id;
  if v_inv is not null then raise exception 'This sticker outward comes from invoice % — change the sticker pcs on that invoice instead.', v_inv; end if;
  for r in select item_id from india_release_lines where release_id = p_id loop perform india_assert_item(r.item_id); end loop;
  perform india_unrelease_internal(p_id);
end $$;

create or replace function india_edit_release(p jsonb) returns india_releases
language plpgsql security definer set search_path = public as $$
declare o india_releases%rowtype; v india_releases%rowtype; r record; l jsonb; v_inv text;
begin
  select * into o from india_releases where id = (p->>'id')::bigint for update;
  if o.id is null then raise exception 'This outward no longer exists'; end if;
  if exists (select 1 from india_sales where release_id = o.id) then raise exception 'This stock was released by a sales invoice — change the invoice instead.'; end if;
  if o.adjustment_id is not null then raise exception 'This is part of a stock adjustment — edit the adjustment instead.'; end if;
  select invoice_no into v_inv from export_invoices where id = o.export_invoice_id;
  if v_inv is not null then raise exception 'This sticker outward comes from invoice % — change the sticker pcs on that invoice instead.', v_inv; end if;
  for r in select item_id from india_release_lines where release_id = o.id loop perform india_assert_item(r.item_id); end loop;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    if coalesce((l->>'qty')::numeric, 0) > 0 then perform india_assert_item((l->>'item_id')::bigint); end if;
  end loop;
  perform india_unrelease_internal(o.id);
  v := india_release_internal((p - 'id') || jsonb_build_object('doc_no', o.doc_no));
  update india_releases set created_by = o.created_by, created_at = o.created_at where id = v.id returning * into v;
  return v;
end $$;

revoke execute on function india_sync_invoice_stickers(bigint) from public, anon;
grant execute on function india_sync_invoice_stickers(bigint) to authenticated;
revoke execute on function india_invoice_stickers_back() from public, anon, authenticated;

notify pgrst, 'reload schema';
