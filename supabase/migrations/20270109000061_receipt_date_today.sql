-- 61: Customer receipts always carry the date they were entered: a new receipt gets today's date and time,
-- and editing a receipt never changes its date (no back-dated or future-dated receipts from any screen).
create or replace function trg_receipt_date_today() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.receipt_date := now();
  elsif new.receipt_date is distinct from old.receipt_date then
    new.receipt_date := old.receipt_date;
  end if;
  return new;
end $$;
drop trigger if exists receipts_date_today on receipts;
create trigger receipts_date_today before insert or update on receipts
  for each row execute function trg_receipt_date_today();
