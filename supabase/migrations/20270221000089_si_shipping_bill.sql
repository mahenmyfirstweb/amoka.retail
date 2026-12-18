-- 89: Shipping instruction: shipping bill no + date (required on the screen; printed in the description of goods)
alter table shipping_instructions add column if not exists shipping_bill_no text;
alter table shipping_instructions add column if not exists shipping_bill_date date;
notify pgrst, 'reload schema';
