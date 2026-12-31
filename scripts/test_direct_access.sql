-- Run only in the disposable PostgreSQL test database after the migrations.
-- Un usuario con sesión no llega a los datos de nadie sin pasar por el servidor.
begin;

create function pg_temp.denied(statement text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'debía rechazarse: %', statement;
exception when insufficient_privilege then null;
end $$;

insert into auth.users(id) values
  ('de340014-0000-4000-8000-000000000001'), ('de340014-0000-4000-8000-000000000002');
insert into public.families(id, name) values ('de340014-0000-4000-8000-000000000003', 'Ajena');
update public.profiles set family_id = 'de340014-0000-4000-8000-000000000003'
  where id = 'de340014-0000-4000-8000-000000000002';
select set_config('request.jwt.claim.sub', 'de340014-0000-4000-8000-000000000001', true);

do $$
declare
  t record;
begin
  assert not exists (select 1 from pg_policies where policyname = 'Allow all for authenticated');

  set local role authenticated;
  for t in select tablename from pg_tables where schemaname = 'public'
           and tablename not in ('profiles', 'family_loans', 'family_loan_signatures',
             'family_loan_payments', 'payment_receipts', 'payment_receipt_signatures')
  loop
    perform pg_temp.denied(format('select 1 from public.%I', t.tablename));
    perform pg_temp.denied(format('delete from public.%I', t.tablename));
  end loop;

  -- Solo ve su perfil, y no puede meterse en otra familia.
  assert (select count(*) = 1 from public.profiles);
  update public.profiles set onboarding_completed = true;
  assert (select onboarding_completed from public.profiles);
  perform pg_temp.denied('update public.profiles set family_id = ''de340014-0000-4000-8000-000000000003''');
  perform pg_temp.denied('delete from public.profiles');

  set local role anon;
  for t in select tablename from pg_tables where schemaname = 'public' loop
    perform pg_temp.denied(format('select 1 from public.%I', t.tablename));
  end loop;
  reset role;
  assert (select not coalesce(onboarding_completed, false) from public.profiles
    where id = 'de340014-0000-4000-8000-000000000002');
end $$;

rollback;
