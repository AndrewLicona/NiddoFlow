-- Run only in the disposable PostgreSQL test database after the migrations.
begin;
grant usage on schema auth to service_role;
grant select on public.profiles to service_role;
grant select, insert, update on public.accounts, public.transactions to service_role;

do $$
declare
  owner_id constant uuid := 'de340011-0000-4000-8000-000000000001';
  family constant uuid := 'de340011-0000-4000-8000-000000000002';
  bank constant uuid := 'de340011-0000-4000-8000-000000000003';
  card constant uuid := 'de340011-0000-4000-8000-000000000004';
  payment constant uuid := 'de340011-0000-4000-8000-000000000005';
  reversal constant uuid := 'de340011-0000-4000-8000-000000000006';
  scanned constant uuid := 'de340011-0000-4000-8000-000000000007';
begin
  insert into auth.users(id) values (owner_id);
  insert into public.families(id, name) values (family, 'Tarjetas de prueba');
  update public.profiles set family_id = family where id = owner_id;
  set local role service_role;

  insert into public.accounts(id, name, type, family_id, balance)
    values (bank, 'Banco', 'joint', family, 1000000);
  insert into public.accounts(id, name, type, family_id, user_id, kind, card_balance, credit_limit, statement_day, payment_day)
    values (card, 'Tarjeta', 'personal', family, owner_id, 'credit_card', -20000, 1000000, 15, 2);
  insert into public.transactions(description, amount, type, family_id, user_id, account_id)
    values ('Compra', 300000, 'expense', family, owner_id, card);
  assert (select kind = 'cash' and balance = 1000000 from public.accounts where id = bank);
  assert (select card_balance = -320000 from public.accounts where id = card);

  perform public.pay_credit_card(owner_id, card, bank, 100000, payment);
  perform public.pay_credit_card(owner_id, card, bank, 100000, payment);
  assert (select balance = 900000 from public.accounts where id = bank);
  assert (select card_balance = -220000 from public.accounts where id = card);

  perform public.pay_credit_card(owner_id, card, bank, 100000, reversal, payment);
  assert (select balance = 1000000 from public.accounts where id = bank);
  assert (select card_balance = -320000 from public.accounts where id = card);
  assert (select sum(amount) = 300000 from public.transactions where family_id = family and type = 'expense');
  assert (select count(*) = 2 from public.transactions where family_id = family and type = 'transfer');

  -- Abono con los datos del comprobante leído por el OCR.
  perform public.pay_credit_card(p_user_id => owner_id, p_card_id => card, p_account_id => bank, p_amount => 40000,
    p_payment_id => scanned, p_description => 'Pago Visa', p_date => '2026-02-01T15:00:00Z',
    p_details => '{"receipt_url": "r.jpg", "source": "ocr", "image_hash": "abc"}');
  assert (select description = 'Pago Visa' and date = '2026-02-01T15:00:00Z' and receipt_url = 'r.jpg'
          and source = 'ocr' and image_hash = 'abc' and is_card_payment from public.transactions where id = scanned);
  assert (select card_balance = -280000 from public.accounts where id = card);
  assert (select balance = 960000 from public.accounts where id = bank);
end $$;

rollback;
