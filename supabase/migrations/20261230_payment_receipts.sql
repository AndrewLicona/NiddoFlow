-- Recibos de pago con la firma de toda la familia, aportes al ahorro y resumen
-- mensual sin las cuentas personales de los demás.
--
-- ORDEN: aplícala ANTES de desplegar la versión de la app que la usa, y después de
-- 20261228_family_loans.sql. La versión anterior de la app sigue funcionando.
--
-- Reglas del recibo:
--   * Cada pago de una deuda y cada abono a un préstamo familiar crea un recibo.
--   * Lo firman todos los miembros que había en la familia ese día.
--   * El pago ya está hecho: la firma lo confirma, no lo retiene.

begin;

create table if not exists payment_receipts (
  id uuid primary key, -- el mismo id del pago: reintentar no crea otro recibo
  family_id uuid not null references families(id) on delete cascade,
  debt_id uuid references debts(id) on delete cascade,
  loan_id uuid references family_loans(id) on delete cascade,
  concept text not null,
  amount numeric(16,2) not null check (amount > 0),
  paid_by uuid not null references auth.users(id),
  paid_on date not null,
  transaction_id uuid references transactions(id) on delete set null,
  created_at timestamptz not null default now(),
  check (num_nonnulls(debt_id, loan_id) = 1)
);
create index if not exists payment_receipts_family_idx on payment_receipts (family_id, created_at desc);
create index if not exists payment_receipts_debt_idx on payment_receipts (debt_id);
create index if not exists payment_receipts_loan_idx on payment_receipts (loan_id);
create index if not exists payment_receipts_tx_idx on payment_receipts (transaction_id);

create table if not exists payment_receipt_signatures (
  receipt_id uuid not null references payment_receipts(id) on delete cascade,
  user_id uuid not null references auth.users(id),
  signer_name text not null,
  signature text, -- trazo de la firma como ruta SVG
  signed_at timestamptz,
  primary key (receipt_id, user_id)
);

-- Igual que en los préstamos: nadie escribe una firma directamente.
alter table payment_receipts enable row level security;
alter table payment_receipt_signatures enable row level security;

drop policy if exists "Family reads its receipts" on payment_receipts;
create policy "Family reads its receipts" on payment_receipts for select to authenticated
  using (family_id = (select p.family_id from public.profiles p where p.id = auth.uid()));
drop policy if exists "Family reads its receipt signatures" on payment_receipt_signatures;
create policy "Family reads its receipt signatures" on payment_receipt_signatures for select to authenticated
  using (exists (select 1 from public.payment_receipts r where r.id = receipt_id));

revoke all on payment_receipts, payment_receipt_signatures from anon, authenticated;
grant select on payment_receipts, payment_receipt_signatures to authenticated;
grant select, insert, update on payment_receipts, payment_receipt_signatures to service_role;

-- Todo recibo nace con una firma pendiente por miembro.
create or replace function public.request_receipt_signatures()
returns trigger
language plpgsql set search_path = public, pg_temp
as $$
begin
  insert into public.payment_receipt_signatures (receipt_id, user_id, signer_name)
    select new.id, id, coalesce(nullif(trim(full_name), ''), email, 'Familiar')
    from public.profiles where family_id = new.family_id;
  return null;
end;
$$;
create or replace trigger request_receipt_signatures
after insert on public.payment_receipts
for each row execute function public.request_receipt_signatures();

create or replace function public.create_loan_payment_receipt()
returns trigger
language plpgsql set search_path = public, pg_temp
as $$
begin
  insert into public.payment_receipts
    (id, family_id, loan_id, concept, amount, paid_by, paid_on, transaction_id)
    select new.id, l.family_id, l.id, l.reason, new.amount, new.user_id, new.paid_on, new.transaction_id
    from public.family_loans l where l.id = new.loan_id;
  return null;
end;
$$;
create or replace trigger create_loan_payment_receipt
after insert on public.family_loan_payments
for each row execute function public.create_loan_payment_receipt();

-- Movimiento, saldo, deuda y recibo cambian juntos o no cambia nada.
create or replace function public.pay_family_debt(
  p_user_id uuid, p_debt_id uuid, p_account_id uuid, p_amount numeric, p_payment_id uuid,
  p_category_id uuid default null, p_description text default null, p_receipt_url text default null,
  p_today date default (now() at time zone 'America/Bogota')::date
)
returns numeric -- lo que queda por pagar
language plpgsql set search_path = public, pg_temp
as $$
declare
  debt public.debts%rowtype;
  wallet public.accounts%rowtype;
  pays boolean;
  remaining numeric;
  category uuid;
  tx_id uuid;
begin
  select d.* into debt from public.debts d
    join public.profiles p on p.id = p_user_id and p.family_id = d.family_id
    where d.id = p_debt_id for update of d;
  if not found then
    raise exception using errcode = '22023', message = 'No se encontró la deuda';
  end if;
  if exists (select 1 from public.payment_receipts
             where id = p_payment_id and debt_id = debt.id and amount = p_amount) then
    return debt.remaining_amount; -- reintento del mismo pago
  end if;
  if debt.status <> 'active' then
    raise exception using errcode = '22023', message = 'Esta deuda ya está pagada';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception using errcode = '22023', message = 'Escribe un monto válido';
  end if;

  select * into wallet from public.accounts where id = p_account_id and family_id = debt.family_id
    and (type = 'joint' or user_id = p_user_id) for update;
  if not found then
    raise exception using errcode = '22023', message = 'Elige una cuenta compartida o una personal tuya';
  end if;

  pays := debt.type = 'to_pay';
  select id into category from public.categories
    where id = p_category_id and (is_default or family_id = debt.family_id);
  if category is null then
    select id into category from public.categories where is_default
      and name = case when pays then 'Préstamos Otorgados' else 'Préstamos Recibidos' end limit 1;
  end if;

  insert into public.transactions
    (description, amount, type, account_id, user_id, family_id, category_id, receipt_url)
    values (case when pays then '[PAGO DEUDA] ' else '[COBRO DEUDA] ' end
        || coalesce(nullif(trim(p_description), ''), debt.description),
      p_amount, case when pays then 'expense' else 'income' end,
      wallet.id, p_user_id, debt.family_id, category, p_receipt_url)
    returning id into tx_id;
  -- Saldo calculado desde el valor previo, haya o no un trigger que ya lo moviera.
  -- La deuda de una tarjeta la lleva su propio trigger.
  if wallet.kind = 'cash' then
    update public.accounts
      set balance = coalesce(wallet.balance, 0) + case when pays then -p_amount else p_amount end
      where id = wallet.id;
  end if;

  remaining := greatest(0, debt.remaining_amount - p_amount);
  update public.debts set remaining_amount = remaining,
    status = case when remaining = 0 then 'paid' else 'active' end where id = debt.id;
  insert into public.payment_receipts
    (id, family_id, debt_id, concept, amount, paid_by, paid_on, transaction_id)
    values (p_payment_id, debt.family_id, debt.id, debt.description, p_amount, p_user_id, p_today, tx_id);
  return remaining;
end;
$$;

create or replace function public.list_payment_receipts(p_user_id uuid)
returns jsonb
language sql stable set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'debt_id', r.debt_id,
    'loan_id', r.loan_id,
    'concept', r.concept,
    'amount', r.amount,
    'paid_on', r.paid_on,
    'paid_by_name', coalesce(payer.full_name, payer.email, 'Familiar'),
    'can_sign', exists (select 1 from public.payment_receipt_signatures s
      where s.receipt_id = r.id and s.user_id = p_user_id and s.signed_at is null),
    'signatures', (
      select coalesce(jsonb_agg(jsonb_build_object('user_id', s.user_id, 'name', s.signer_name,
        'signature', s.signature, 'signed_at', s.signed_at) order by s.signer_name, s.user_id), '[]'::jsonb)
      from public.payment_receipt_signatures s where s.receipt_id = r.id)
  ) order by r.created_at desc), '[]'::jsonb)
  from public.payment_receipts r
  join public.profiles me on me.id = p_user_id and me.family_id = r.family_id
  left join public.profiles payer on payer.id = r.paid_by;
$$;

create or replace function public.sign_payment_receipt(p_user_id uuid, p_receipt_id uuid, p_signature text)
returns void
language plpgsql set search_path = public, pg_temp
as $$
begin
  if coalesce(p_signature, '') = '' then
    raise exception using errcode = '22023', message = 'Falta la firma';
  end if;
  update public.payment_receipt_signatures s set signature = p_signature, signed_at = now()
    from public.payment_receipts r
    join public.profiles p on p.id = p_user_id and p.family_id = r.family_id
    where r.id = p_receipt_id and s.receipt_id = r.id and s.user_id = p_user_id and s.signed_at is null;
  if not found then
    raise exception using errcode = '22023', message = 'Tu firma no está pendiente en este recibo';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Cuánto ha aportado cada miembro al ahorro de la familia
-- ---------------------------------------------------------------------------
-- Cuenta el dinero que pasa a ser de todos: ingresos y transferencias a cuentas
-- compartidas, y aportes a metas pagados desde una cuenta personal. No cuenta el
-- saldo inicial, el dinero prestado ni lo que se devuelve de un préstamo. Un aporte a
-- una meta desde una cuenta compartida tampoco: ese dinero ya se contó al entrar.
create or replace function public.family_savings_by_member(p_user_id uuid)
returns jsonb
language sql stable set search_path = public, pg_temp
as $$
  with family as (select family_id as id from public.profiles where id = p_user_id),
  contributions as (
    select case when t.type = 'transfer' then a.user_id else t.user_id end as user_id, t.amount
    from public.transactions t
    join family f on f.id = t.family_id
    join public.accounts a on a.id = t.account_id
    left join public.accounts target on target.id = t.target_account_id
    where (t.type = 'income' and a.type = 'joint' and a.kind = 'cash'
        and t.description <> 'Saldo Inicial'
        and t.description not like '[PRESTAMO RECIBIDO]%' and t.description not like '[COBRO DEUDA]%')
      or (t.type = 'transfer' and a.type = 'personal' and target.type = 'joint' and target.kind = 'cash'
        and not exists (select 1 from public.family_loan_payments p where p.transaction_id = t.id))
      -- El texto lo escribe goals_service.py al registrar el aporte.
      or (t.type = 'expense' and a.type = 'personal' and t.description like 'Aporte a meta: %')
  ),
  totals as (
    select m.user_id, sum(m.amount) as amount from (
      select user_id, amount from contributions
      union all
      select p.id, 0 from public.profiles p join family f on f.id = p.family_id
    ) m group by m.user_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', t.user_id,
    'member', coalesce(nullif(trim(p.full_name), ''), p.email, 'Sin asignar'),
    'amount', t.amount,
    'percent', coalesce(round(t.amount * 100 / nullif((select sum(amount) from totals), 0), 1), 0)
  ) order by t.amount desc, p.full_name), '[]'::jsonb)
  from totals t left join public.profiles p on p.id = t.user_id;
$$;

-- ---------------------------------------------------------------------------
-- Resumen mensual: sin los movimientos de cuentas personales ajenas
-- ---------------------------------------------------------------------------
-- La versión anterior sumaba los de toda la familia, personales incluidos.
drop function if exists public.get_dashboard_summary(uuid);
create function public.get_dashboard_summary(p_user_id uuid)
returns json
language sql stable set search_path = public, pg_temp
as $$
  with visible as (
    select a.id, a.balance from public.accounts a
    join public.profiles p on p.id = p_user_id and p.family_id = a.family_id
    where a.type = 'joint' or a.user_id = p_user_id
  ),
  months as (
    select to_char(t.date at time zone 'utc', 'YYYY-MM') as month,
      coalesce(sum(t.amount) filter (where t.type = 'income'), 0) as income,
      coalesce(sum(t.amount) filter (where t.type = 'expense'), 0) as expense
    from public.transactions t join visible v on v.id = t.account_id
    where t.date >= now() - interval '180 days'
    group by 1
  ),
  this_month as (select * from months where month = to_char(now() at time zone 'utc', 'YYYY-MM'))
  select json_build_object(
    'total_balance', coalesce((select sum(balance) from visible), 0),
    'monthly_income', coalesce((select income from this_month), 0),
    'monthly_expense', coalesce((select expense from this_month), 0),
    'trends', coalesce((select json_agg(json_build_object('date', month, 'income', income, 'expense', expense)
      order by month) from months), '[]'::json))
  from public.profiles where id = p_user_id and family_id is not null;
$$;

-- Solo el servidor puede ejecutar estas funciones.
do $$
declare
  fn regprocedure;
begin
  for fn in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      'request_receipt_signatures', 'create_loan_payment_receipt', 'pay_family_debt',
      'list_payment_receipts', 'sign_payment_receipt', 'family_savings_by_member', 'get_dashboard_summary')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end $$;

commit;
