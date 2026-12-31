-- Run only in the disposable PostgreSQL test database after the migrations.
begin;
grant usage on schema auth to service_role;
grant select on public.profiles, public.families, public.categories to service_role;
grant select, insert, update, delete on public.accounts, public.transactions, public.debts to service_role;

create function pg_temp.fails(statement text, expected text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'debía fallar: %', statement;
exception when sqlstate '22023' then
  assert sqlerrm like '%' || expected || '%', format('esperaba «%s», llegó «%s»', expected, sqlerrm);
end $$;

do $$
declare
  ana constant uuid := 'de340013-0000-4000-8000-000000000001';
  beto constant uuid := 'de340013-0000-4000-8000-000000000002';
  intruso constant uuid := 'de340013-0000-4000-8000-000000000003';
  family constant uuid := 'de340013-0000-4000-8000-000000000004';
  fund constant uuid := 'de340013-0000-4000-8000-000000000005';
  ana_acc constant uuid := 'de340013-0000-4000-8000-000000000006';
  beto_acc constant uuid := 'de340013-0000-4000-8000-000000000007';
  debt constant uuid := 'de340013-0000-4000-8000-000000000008';
  pay1 constant uuid := 'de340013-0000-4000-8000-000000000009';
  loan constant uuid := 'de340013-0000-4000-8000-00000000000a';
  view jsonb;
  summary json;
begin
  insert into auth.users(id) values (ana), (beto), (intruso);
  insert into public.families(id, name) values (family, 'Recibos de prueba');
  update public.profiles set family_id = family, full_name = case id when ana then 'Ana' else 'Beto' end
    where id in (ana, beto);
  set local role service_role;
  insert into public.accounts(id, name, type, family_id, user_id, balance) values
    (fund, 'Ahorro', 'joint', family, null, 1000),
    (ana_acc, 'Ana', 'personal', family, ana, 500),
    (beto_acc, 'Beto', 'personal', family, beto, 500);
  insert into public.debts(id, family_id, description, total_amount, remaining_amount, type, status)
    values (debt, family, 'Nevera', 300, 300, 'to_pay', 'active');

  -- Pago de una deuda: mueve el dinero una sola vez y pide la firma de todos.
  perform pg_temp.fails(format('select public.pay_family_debt(%L, %L, %L, 1, uuid_generate_v4())', intruso, debt, fund), 'No se encontró');
  perform pg_temp.fails(format('select public.pay_family_debt(%L, %L, %L, 1, uuid_generate_v4())', ana, debt, beto_acc), 'personal tuya');
  perform pg_temp.fails(format('select public.pay_family_debt(%L, %L, %L, 0, uuid_generate_v4())', ana, debt, fund), 'válido');
  assert public.pay_family_debt(ana, debt, fund, 100, pay1) = 200;
  assert public.pay_family_debt(ana, debt, fund, 100, pay1) = 200, 'reintento';
  assert (select balance = 900 from public.accounts where id = fund);
  assert (select count(*) = 1 from public.transactions where family_id = family and type = 'expense');
  view := public.list_payment_receipts(beto) -> 0;
  assert (view->>'can_sign')::boolean and jsonb_array_length(view->'signatures') = 2, view::text;
  assert view->>'paid_by_name' = 'Ana' and view->>'debt_id' = debt::text;
  assert public.list_payment_receipts(intruso) = '[]'::jsonb, 'otra familia no ve recibos';

  -- Cada quien firma lo suyo, una vez.
  perform pg_temp.fails(format('select public.sign_payment_receipt(%L, %L, %L)', intruso, pay1, 'M1 1'), 'no está pendiente');
  perform public.sign_payment_receipt(beto, pay1, 'M1 1');
  perform pg_temp.fails(format('select public.sign_payment_receipt(%L, %L, %L)', beto, pay1, 'M2 2'), 'no está pendiente');
  assert not (public.list_payment_receipts(beto) -> 0 ->> 'can_sign')::boolean;
  assert (public.list_payment_receipts(ana) -> 0 ->> 'can_sign')::boolean;

  -- Saldar la deuda la cierra.
  assert public.pay_family_debt(beto, debt, beto_acc, 200, uuid_generate_v4()) = 0;
  assert (select status = 'paid' from public.debts where id = debt);
  perform pg_temp.fails(format('select public.pay_family_debt(%L, %L, %L, 1, uuid_generate_v4())', ana, debt, fund), 'ya está pagada');

  -- El abono a un préstamo familiar también crea recibo.
  perform public.create_family_loan(ana, loan, fund, beto, 'Moto', 100, 0, 0, 1, 'monthly', '2099-01-01');
  perform public.sign_family_loan(ana, loan, 'M1 1');
  perform public.sign_family_loan(beto, loan, 'M1 1', beto_acc);
  perform public.pay_family_loan(beto, loan, beto_acc, 40, uuid_generate_v4());
  assert (select count(*) = 1 from public.payment_receipts where loan_id = loan and amount = 40);
  assert (select count(*) = 2 from public.payment_receipt_signatures s
          join public.payment_receipts r on r.id = s.receipt_id where r.loan_id = loan);

  -- Ahorro: Ana 300 (200 + 100 de transferencia), Beto 100 (meta). Nada más cuenta.
  assert (select sum((e->>'amount')::numeric) = 0 from jsonb_array_elements(public.family_savings_by_member(ana)) e),
    'los abonos de préstamo no son ahorro';
  insert into public.transactions(description, amount, type, account_id, target_account_id, user_id, family_id) values
    ('Consignación', 200, 'income', fund, null, ana, family),
    ('Al ahorro', 100, 'transfer', ana_acc, fund, beto, family),
    ('Aporte a meta: Viaje', 100, 'expense', beto_acc, null, beto, family),
    ('Aporte a meta: Viaje', 70, 'expense', fund, null, beto, family),
    ('Saldo Inicial', 999, 'income', fund, null, beto, family),
    ('[COBRO DEUDA] x', 50, 'income', fund, null, beto, family),
    ('Sueldo', 5000, 'income', beto_acc, null, beto, family);
  view := public.family_savings_by_member(ana);
  assert jsonb_array_length(view) = 2, view::text;
  assert view->0->>'member' = 'Ana' and (view->0->>'percent')::numeric = 75, view::text;
  assert (view->1->>'amount')::numeric = 100, view::text;

  -- El resumen de Ana no incluye la cuenta personal de Beto (su sueldo ni sus gastos).
  summary := public.get_dashboard_summary(ana);
  assert (summary->>'monthly_income')::numeric = 200 + 999 + 50, summary::text;
  assert (summary->>'monthly_expense')::numeric = 100 + 70, summary::text;
  assert public.get_dashboard_summary(intruso) is null;
end $$;

set local role authenticated;
do $$ begin
  begin
    update public.payment_receipt_signatures set signed_at = now();
    raise exception 'debía fallar: firma directa';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sign_payment_receipt(auth.uid(), 'de340013-0000-4000-8000-000000000009', 'M1 1');
    raise exception 'debía fallar: función sin permiso';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

delete from public.families where id = 'de340013-0000-4000-8000-000000000004';
set constraints all immediate;
do $$ begin
  assert not exists (select 1 from public.payment_receipts);
end $$;
rollback;
