-- Run only in the disposable PostgreSQL test database after the migrations.
begin;
grant usage on schema auth to service_role;
grant select on public.profiles, public.families to service_role;
grant select, insert, update, delete on public.accounts, public.transactions to service_role;

create function pg_temp.fails(statement text, expected text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'debía fallar: %', statement;
exception when sqlstate '22023' then
  assert sqlerrm like '%' || expected || '%', format('esperaba «%s», llegó «%s»', expected, sqlerrm);
end $$;

do $$
declare
  ana constant uuid := 'de340012-0000-4000-8000-000000000001';
  beto constant uuid := 'de340012-0000-4000-8000-000000000002';
  caro constant uuid := 'de340012-0000-4000-8000-000000000003';
  intruso constant uuid := 'de340012-0000-4000-8000-000000000004';
  family constant uuid := 'de340012-0000-4000-8000-000000000005';
  fund constant uuid := 'de340012-0000-4000-8000-000000000006';
  beto_acc constant uuid := 'de340012-0000-4000-8000-000000000007';
  ana_acc constant uuid := 'de340012-0000-4000-8000-000000000008';
  loan constant uuid := 'de340012-0000-4000-8000-000000000009';
  loan2 constant uuid := 'de340012-0000-4000-8000-00000000000a';
  pay1 constant uuid := 'de340012-0000-4000-8000-00000000000b';
  view jsonb;
begin
  insert into auth.users(id) values (ana), (beto), (caro), (intruso);
  insert into public.families(id, name) values (family, 'Préstamos de prueba');
  update public.profiles set family_id = family, full_name = 'Miembro' where id in (ana, beto, caro);
  set local role service_role;
  insert into public.accounts(id, name, type, family_id, user_id, balance) values
    (fund, 'Ahorro', 'joint', family, null, 1000000),
    (beto_acc, 'Beto', 'personal', family, beto, 0),
    (ana_acc, 'Ana', 'personal', family, ana, 50000);

  -- 600.000 al 10% en 3 cuotas mensuales de 220.000; mora 3% mensual.
  perform public.create_family_loan(ana, loan, fund, beto, 'Moto', 600000, 10, 3, 3, 'monthly', '2026-01-31', '2026-01-01');
  perform public.create_family_loan(ana, loan, fund, beto, 'Moto', 600000, 10, 3, 3, 'monthly', '2026-01-31', '2026-01-01');
  assert (select count(*) = 3 from public.family_loan_signatures where loan_id = loan);
  assert (select array_agg(due_date order by number) = array['2026-01-31', '2026-02-28', '2026-03-31']::date[]
          from public.family_loan_schedule(loan)), 'fin de mes';

  -- Quién puede firmar y con qué.
  perform pg_temp.fails(format('select public.sign_family_loan(%L, %L, %L)', intruso, loan, 'M1 1'), 'No se encontró');
  perform pg_temp.fails(format('select public.sign_family_loan(%L, %L, %L, %L)', beto, loan, 'M1 1', ana_acc), 'cuenta personal');
  assert public.sign_family_loan(ana, loan, 'M1 1', null, '2026-01-02') = 'pending';
  perform pg_temp.fails(format('select public.sign_family_loan(%L, %L, %L)', ana, loan, 'M1 1'), 'no está pendiente');
  assert public.sign_family_loan(beto, loan, 'M1 1', beto_acc, '2026-01-02') = 'pending';
  assert (select balance = 1000000 from public.accounts where id = fund), 'sin todas las firmas no se mueve dinero';
  assert public.sign_family_loan(caro, loan, 'M1 1', null, '2026-01-02') = 'active';
  assert (select balance = 400000 from public.accounts where id = fund);
  assert (select balance = 600000 from public.accounts where id = beto_acc);

  -- Al día no hay mora: la fecha límite cuenta como a tiempo.
  assert public.family_loan_late_interest(loan, '2026-01-31') = 0;
  -- 10 días tarde: 220.000 x 3% / 30 x 10 = 2.200.
  assert public.family_loan_late_interest(loan, '2026-02-10') = 2200;
  view := public.list_family_loans(beto, '2026-02-10') -> 0;
  assert (view->>'remaining')::numeric = 662200 and (view->>'overdue')::numeric = 220000, view::text;
  assert (view->>'is_borrower')::boolean and not (view->>'can_sign')::boolean;
  assert public.list_family_loans(intruso, '2026-02-10') = '[]'::jsonb, 'otra familia no ve nada';

  -- Paga la cuota vencida; repetir el mismo abono no cobra dos veces.
  perform pg_temp.fails(format('select public.pay_family_loan(%L, %L, %L, 1000, uuid_generate_v4())', ana, loan, ana_acc), 'Solo quien recibió');
  perform pg_temp.fails(format('select public.pay_family_loan(%L, %L, %L, 1000, uuid_generate_v4())', beto, loan, fund), 'cuenta personal');
  assert public.pay_family_loan(beto, loan, beto_acc, 220000, pay1, '2026-02-10') = 442200;
  assert public.pay_family_loan(beto, loan, beto_acc, 220000, pay1, '2026-02-10') = 442200;
  assert (select balance = 380000 from public.accounts where id = beto_acc);
  assert public.family_loan_late_interest(loan, '2026-02-28') = 2200, 'la mora se detiene al ponerse al día';
  perform pg_temp.fails(format('select public.pay_family_loan(%L, %L, %L, 442201, uuid_generate_v4(), %L)', beto, loan, beto_acc, '2026-02-10'), 'supera');

  -- Los movimientos del préstamo no se tocan desde el historial.
  perform pg_temp.fails(format('delete from public.transactions where family_id = %L', family), 'préstamo familiar');
  perform pg_temp.fails(format('update public.transactions set amount = 1 where family_id = %L', family), 'préstamo familiar');
  update public.transactions set description = 'Otro nombre' where family_id = family;

  -- Pagar todo cierra el préstamo y congela la mora.
  update public.accounts set balance = 500000 where id = beto_acc;
  assert public.pay_family_loan(beto, loan, beto_acc, 442200, uuid_generate_v4(), '2026-02-20') = 0;
  assert (select status = 'paid' from public.family_loans where id = loan);
  assert public.family_loan_late_interest(loan, '2027-02-20') = 2200;
  assert (select balance = 1062200 from public.accounts where id = fund), 'el fondo recupera capital, interés y mora';

  -- Cuenta personal, saldo insuficiente, rechazo.
  perform pg_temp.fails(format('select public.create_family_loan(%L, uuid_generate_v4(), %L, %L, %L, 1000, 0, 0, 1, %L, %L)', beto, ana_acc, beto, 'x', 'monthly', '2099-01-01'), 'personal tuya');
  perform pg_temp.fails(format('select public.create_family_loan(%L, uuid_generate_v4(), %L, %L, %L, 50001, 0, 0, 1, %L, %L)', ana, ana_acc, beto, 'x', 'monthly', '2099-01-01'), 'saldo');
  perform public.create_family_loan(ana, loan2, ana_acc, beto, 'Mercado', 50000, 0, 0, 1, 'monthly', '2099-01-01');
  assert jsonb_path_query_first(public.list_family_loans(beto), '$[*] ? (@.reason == "Mercado")') ->> 'source_name' = 'Cuenta personal de Miembro', 'no revela el nombre de la cuenta';
  assert jsonb_path_query_first(public.list_family_loans(ana), '$[*] ? (@.reason == "Mercado")') ->> 'source_name' = 'Ana';
  perform public.sign_family_loan(ana, loan2, 'M1 1');
  perform public.sign_family_loan(beto, loan2, 'M1 1', beto_acc);
  update public.accounts set balance = 10 where id = ana_acc;
  perform pg_temp.fails(format('select public.sign_family_loan(%L, %L, %L)', caro, loan2, 'M1 1'), 'saldo suficiente');
  assert (select signed_at is null from public.family_loan_signatures where loan_id = loan2 and user_id = caro);
  assert public.decline_family_loan(caro, loan2) = 'rejected';
  perform pg_temp.fails(format('select public.sign_family_loan(%L, %L, %L)', caro, loan2, 'M1 1'), 'pendiente');
end $$;

-- Un usuario con sesión no puede leer préstamos ajenos ni escribir firmas por su cuenta.
set local role authenticated;
set local "request.jwt.claim.sub" = 'de340012-0000-4000-8000-000000000004';
do $$ begin
  begin
    update public.family_loan_signatures set signed_at = now();
    raise exception 'debía fallar: firma directa';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sign_family_loan(auth.uid(), 'de340012-0000-4000-8000-000000000009', 'M1 1');
    raise exception 'debía fallar: función sin permiso';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Una cuenta con préstamos no se puede borrar; la familia entera, sí.
do $$ begin
  begin
    delete from public.accounts where id = 'de340012-0000-4000-8000-000000000008';
    set constraints all immediate;
    raise exception 'debía fallar: cuenta con préstamos';
  exception when foreign_key_violation then null; end;
end $$;
set constraints all deferred;
delete from public.families where id = 'de340012-0000-4000-8000-000000000005';
set constraints all immediate;
do $$ begin
  assert not exists (select 1 from public.family_loans);
end $$;
rollback;
