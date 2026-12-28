-- Préstamos entre miembros de la familia y abonos a tarjeta con comprobante.
--
-- ORDEN: aplícala ANTES de desplegar la versión de la app que la usa. La versión
-- anterior sigue funcionando: los parámetros nuevos de pay_credit_card son opcionales.
--
-- Reglas del préstamo:
--   * El dinero sale de una cuenta compartida o de una personal de quien lo ofrece.
--   * Firman todos los miembros. La última firma mueve el dinero.
--   * Total pactado = monto + interés acordado, repartido en cuotas en pesos enteros.
--   * Mora: cada día de atraso suma (cuotas vencidas sin pagar) x tasa mensual / 30.
--     Es interés simple: no se cobra mora sobre la mora.
--   * Los abonos cubren primero lo pactado y después la mora.

begin;

create table if not exists family_loans (
  id uuid primary key default uuid_generate_v4(),
  family_id uuid not null references families(id) on delete cascade,
  -- Diferidas: impiden borrar una cuenta con préstamos, pero no la familia entera.
  account_id uuid not null references accounts(id) deferrable initially deferred,
  lender_id uuid references auth.users(id), -- null si sale de una cuenta compartida
  borrower_id uuid not null references auth.users(id),
  borrower_account_id uuid references accounts(id) deferrable initially deferred,
  created_by uuid not null references auth.users(id),
  reason text not null check (char_length(reason) between 1 and 200),
  principal numeric(16,0) not null check (principal > 0),
  interest_rate numeric(5,2) not null check (interest_rate between 0 and 100),
  late_rate numeric(5,2) not null check (late_rate between 0 and 100),
  total numeric(16,0) not null check (total >= principal),
  installments smallint not null check (installments between 1 and 60),
  frequency text not null check (frequency in ('weekly', 'biweekly', 'monthly')),
  first_due_date date not null,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'paid', 'rejected', 'cancelled')),
  disbursement_transaction_id uuid references transactions(id) on delete set null,
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  closed_at timestamptz
);
create index if not exists family_loans_family_idx on family_loans (family_id, created_at desc);

create table if not exists family_loan_signatures (
  loan_id uuid not null references family_loans(id) on delete cascade,
  user_id uuid not null references auth.users(id),
  signer_name text not null,
  signature text, -- trazo de la firma como ruta SVG
  signed_at timestamptz,
  rejected_at timestamptz,
  primary key (loan_id, user_id)
);

create table if not exists family_loan_payments (
  id uuid primary key,
  loan_id uuid not null references family_loans(id) on delete cascade,
  user_id uuid not null references auth.users(id),
  account_id uuid not null references accounts(id) deferrable initially deferred,
  amount numeric(16,0) not null check (amount > 0),
  paid_on date not null,
  transaction_id uuid references transactions(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists family_loan_payments_loan_idx on family_loan_payments (loan_id, paid_on);
create index if not exists family_loan_payments_tx_idx on family_loan_payments (transaction_id);
create index if not exists family_loans_tx_idx on family_loans (disbursement_transaction_id);

-- La app solo lee estas tablas a través del servidor. Nadie puede escribir una
-- firma o un abono directamente, ni siquiera el dueño del préstamo.
alter table family_loans enable row level security;
alter table family_loan_signatures enable row level security;
alter table family_loan_payments enable row level security;

drop policy if exists "Family reads its loans" on family_loans;
create policy "Family reads its loans" on family_loans for select to authenticated
  using (family_id = (select p.family_id from public.profiles p where p.id = auth.uid()));
drop policy if exists "Family reads its loan signatures" on family_loan_signatures;
create policy "Family reads its loan signatures" on family_loan_signatures for select to authenticated
  using (exists (select 1 from public.family_loans l where l.id = loan_id));
drop policy if exists "Family reads its loan payments" on family_loan_payments;
create policy "Family reads its loan payments" on family_loan_payments for select to authenticated
  using (exists (select 1 from public.family_loans l where l.id = loan_id));

revoke all on family_loans, family_loan_signatures, family_loan_payments from anon, authenticated;
grant select on family_loans, family_loan_signatures, family_loan_payments to authenticated;
grant select, insert, update on family_loans, family_loan_signatures, family_loan_payments to service_role;

-- ---------------------------------------------------------------------------
-- Cálculos
-- ---------------------------------------------------------------------------

-- Cuotas en pesos enteros; la última absorbe el redondeo.
create or replace function public.family_loan_schedule(p_loan_id uuid)
returns table (number int, due_date date, amount numeric)
language sql stable set search_path = public, pg_temp
as $$
  select i,
    case l.frequency
      when 'weekly' then l.first_due_date + (i - 1) * 7
      when 'biweekly' then l.first_due_date + (i - 1) * 15
      else (l.first_due_date + make_interval(months => i - 1))::date
    end,
    case when i < l.installments then floor(l.total / l.installments)
      else l.total - floor(l.total / l.installments) * (l.installments - 1) end
  from public.family_loans l, generate_series(1, l.installments) i
  where l.id = p_loan_id;
$$;

-- Un abono cuenta desde el día siguiente: así, la mora que se ve antes de pagar
-- es exactamente la misma que queda registrada después.
create or replace function public.family_loan_late_interest(p_loan_id uuid, p_today date)
returns numeric
language sql stable set search_path = public, pg_temp
as $$
  select coalesce(round(sum(greatest(0, due.amount - paid.amount)) * max(l.late_rate) / 3000), 0)
  from public.family_loans l
  cross join lateral generate_series(1, p_today - l.first_due_date) step
  cross join lateral (
    select coalesce(sum(s.amount), 0) as amount from public.family_loan_schedule(l.id) s
    where s.due_date < l.first_due_date + step
  ) due
  cross join lateral (
    select coalesce(sum(p.amount), 0) as amount from public.family_loan_payments p
    where p.loan_id = l.id and p.paid_on < l.first_due_date + step
  ) paid
  where l.id = p_loan_id and l.status in ('active', 'paid') and l.late_rate > 0;
$$;

create or replace function public.list_family_loans(
  p_user_id uuid,
  p_today date default (now() at time zone 'America/Bogota')::date
)
returns jsonb
language sql stable set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id,
    'reason', l.reason,
    'status', l.status,
    'principal', l.principal,
    'interest_rate', l.interest_rate,
    'late_rate', l.late_rate,
    'agreed_total', l.total,
    'installments', l.installments,
    'frequency', l.frequency,
    'first_due_date', l.first_due_date,
    'created_at', l.created_at,
    'approved_at', l.approved_at,
    -- El nombre de una cuenta personal solo lo ve su dueño.
    'source_name', case when l.lender_id is null or l.lender_id = p_user_id then a.name
      else 'Cuenta personal de ' || coalesce(lender.full_name, 'un familiar') end,
    'borrower_name', coalesce(borrower.full_name, borrower.email, 'Familiar'),
    'is_borrower', l.borrower_id = p_user_id,
    'can_cancel', l.status = 'pending' and l.created_by = p_user_id,
    'can_sign', l.status = 'pending' and exists (
      select 1 from public.family_loan_signatures s
      where s.loan_id = l.id and s.user_id = p_user_id and s.signed_at is null),
    'late_interest', late.amount,
    'paid', paid.amount,
    'remaining', l.total + late.amount - paid.amount,
    'overdue', greatest(0, sched.overdue - paid.amount),
    'schedule', sched.rows,
    'signatures', (
      select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'name', s.signer_name,
        'signature', s.signature, 'signed_at', s.signed_at, 'rejected_at', s.rejected_at)
        order by s.signer_name, s.user_id)
      from public.family_loan_signatures s where s.loan_id = l.id),
    'payments', (
      select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'amount', p.amount, 'paid_on', p.paid_on)
        order by p.created_at desc), '[]'::jsonb)
      from public.family_loan_payments p where p.loan_id = l.id)
  ) order by l.created_at desc), '[]'::jsonb)
  from public.family_loans l
  join public.profiles me on me.id = p_user_id and me.family_id = l.family_id
  join public.accounts a on a.id = l.account_id
  left join public.profiles lender on lender.id = l.lender_id
  left join public.profiles borrower on borrower.id = l.borrower_id
  cross join lateral (select public.family_loan_late_interest(l.id, p_today) as amount) late
  cross join lateral (
    select coalesce(sum(p.amount), 0) as amount from public.family_loan_payments p where p.loan_id = l.id
  ) paid
  cross join lateral (
    select coalesce(sum(c.amount) filter (where c.due_date < p_today), 0) as overdue,
      jsonb_agg(jsonb_build_object('number', c.number, 'due_date', c.due_date, 'amount', c.amount,
        'paid', least(c.amount, greatest(0, paid.amount - c.before))) order by c.number) as rows
    from (
      select s.*, sum(s.amount) over (order by s.number) - s.amount as before
      from public.family_loan_schedule(l.id) s
    ) c
  ) sched;
$$;

-- ---------------------------------------------------------------------------
-- Operaciones
-- ---------------------------------------------------------------------------

create or replace function public.create_family_loan(
  p_user_id uuid, p_loan_id uuid, p_account_id uuid, p_borrower_id uuid, p_reason text,
  p_principal numeric, p_interest_rate numeric, p_late_rate numeric,
  p_installments int, p_frequency text, p_first_due_date date,
  p_today date default (now() at time zone 'America/Bogota')::date
)
returns uuid
language plpgsql set search_path = public, pg_temp
as $$
declare
  user_family uuid;
  source public.accounts%rowtype;
  agreed_total numeric;
begin
  select family_id into user_family from public.profiles where id = p_user_id;
  if user_family is null then
    raise exception using errcode = '22023', message = 'Necesitas pertenecer a una familia';
  end if;
  if exists (select 1 from public.family_loans where id = p_loan_id and created_by = p_user_id) then
    return p_loan_id; -- reintento de la misma solicitud
  end if;

  select * into source from public.accounts
    where id = p_account_id and family_id = user_family and kind = 'cash'
      and (type = 'joint' or user_id = p_user_id);
  if not found then
    raise exception using errcode = '22023', message = 'Elige una cuenta compartida o una personal tuya';
  end if;
  if not exists (select 1 from public.profiles where id = p_borrower_id and family_id = user_family) then
    raise exception using errcode = '22023', message = 'Quien recibe el préstamo debe ser de tu familia';
  end if;
  if source.type = 'personal' and p_borrower_id = p_user_id then
    raise exception using errcode = '22023', message = 'No puedes prestarte dinero de tu propia cuenta';
  end if;
  if (select count(*) from public.profiles where family_id = user_family) < 2 then
    raise exception using errcode = '22023', message = 'Invita a otro miembro: se necesitan al menos dos firmas';
  end if;
  if p_principal is null or p_principal <= 0 or p_principal > 999999999999
     or p_principal <> trunc(p_principal) then
    raise exception using errcode = '22023', message = 'Escribe un monto válido, sin centavos';
  end if;
  if p_first_due_date is null or p_first_due_date <= p_today then
    raise exception using errcode = '22023', message = 'La fecha de pago debe ser posterior a hoy';
  end if;
  if coalesce(source.balance, 0) < p_principal then
    raise exception using errcode = '22023', message = 'La cuenta no tiene saldo suficiente para este préstamo';
  end if;

  agreed_total := round(p_principal * (1 + p_interest_rate / 100));
  if agreed_total < p_installments then
    raise exception using errcode = '22023', message = 'El monto es muy pequeño para tantas cuotas';
  end if;

  insert into public.family_loans
    (id, family_id, account_id, lender_id, borrower_id, created_by, reason, principal,
     interest_rate, late_rate, total, installments, frequency, first_due_date)
    values (p_loan_id, user_family, source.id,
      case when source.type = 'personal' then p_user_id end,
      p_borrower_id, p_user_id, trim(p_reason), p_principal,
      p_interest_rate, p_late_rate, agreed_total, p_installments, p_frequency, p_first_due_date);
  insert into public.family_loan_signatures (loan_id, user_id, signer_name)
    select p_loan_id, id, coalesce(nullif(trim(full_name), ''), email, 'Familiar')
    from public.profiles where family_id = user_family;
  return p_loan_id;
end;
$$;

create or replace function public.sign_family_loan(
  p_user_id uuid, p_loan_id uuid, p_signature text, p_borrower_account_id uuid default null,
  p_today date default (now() at time zone 'America/Bogota')::date
)
returns text
language plpgsql set search_path = public, pg_temp
as $$
declare
  loan public.family_loans%rowtype;
  source public.accounts%rowtype;
  target public.accounts%rowtype;
  tx_id uuid;
begin
  -- El bloqueo evita que dos firmas simultáneas se crean ambas la última.
  select l.* into loan from public.family_loans l
    join public.profiles p on p.id = p_user_id and p.family_id = l.family_id
    where l.id = p_loan_id for update of l;
  if not found then
    raise exception using errcode = '22023', message = 'No se encontró el préstamo';
  end if;
  if loan.status <> 'pending' then
    raise exception using errcode = '22023', message = 'Este préstamo ya no está pendiente de firmas';
  end if;
  if coalesce(p_signature, '') = '' then
    raise exception using errcode = '22023', message = 'Falta la firma';
  end if;

  if p_user_id = loan.borrower_id then
    if not exists (
      select 1 from public.accounts where id = p_borrower_account_id and family_id = loan.family_id
        and type = 'personal' and user_id = p_user_id and kind = 'cash'
    ) then
      raise exception using errcode = '22023', message = 'Elige la cuenta personal donde recibirás el dinero';
    end if;
    update public.family_loans set borrower_account_id = p_borrower_account_id where id = loan.id;
    loan.borrower_account_id := p_borrower_account_id;
  end if;

  update public.family_loan_signatures set signature = p_signature, signed_at = now()
    where loan_id = loan.id and user_id = p_user_id and signed_at is null;
  if not found then
    raise exception using errcode = '22023', message = 'Tu firma no está pendiente en este préstamo';
  end if;
  if exists (select 1 from public.family_loan_signatures where loan_id = loan.id and signed_at is null) then
    return 'pending';
  end if;

  -- Última firma: se entrega el dinero.
  if loan.first_due_date <= p_today then
    raise exception using errcode = '22023',
      message = 'La primera fecha de pago ya pasó. Creen el préstamo de nuevo con otra fecha';
  end if;
  if not exists (select 1 from public.profiles where id = loan.borrower_id and family_id = loan.family_id) then
    raise exception using errcode = '22023', message = 'Quien recibe el préstamo ya no está en la familia';
  end if;
  perform id from public.accounts where id in (loan.account_id, loan.borrower_account_id) order by id for update;
  select * into source from public.accounts where id = loan.account_id;
  select * into target from public.accounts where id = loan.borrower_account_id;
  if coalesce(source.balance, 0) < loan.principal then
    raise exception using errcode = '22023',
      message = 'La cuenta que presta ya no tiene saldo suficiente. No se guardó tu firma';
  end if;

  insert into public.transactions
    (description, amount, type, account_id, target_account_id, user_id, family_id)
    values ('Préstamo familiar: ' || loan.reason, loan.principal, 'transfer',
      source.id, target.id, loan.borrower_id, loan.family_id)
    returning id into tx_id;
  -- Saldos calculados desde el valor previo, haya o no un trigger que ya los moviera.
  update public.accounts set balance = coalesce(source.balance, 0) - loan.principal where id = source.id;
  update public.accounts set balance = coalesce(target.balance, 0) + loan.principal where id = target.id;
  update public.family_loans set status = 'active', approved_at = now(), disbursement_transaction_id = tx_id
    where id = loan.id;
  return 'active';
end;
$$;

-- Quien creó la solicitud la cancela; cualquier otro miembro la rechaza.
create or replace function public.decline_family_loan(p_user_id uuid, p_loan_id uuid)
returns text
language plpgsql set search_path = public, pg_temp
as $$
declare
  loan public.family_loans%rowtype;
  new_status text;
begin
  select l.* into loan from public.family_loans l
    join public.profiles p on p.id = p_user_id and p.family_id = l.family_id
    where l.id = p_loan_id for update of l;
  if not found or loan.status <> 'pending' then
    raise exception using errcode = '22023', message = 'Este préstamo ya no está pendiente de firmas';
  end if;
  new_status := case when loan.created_by = p_user_id then 'cancelled' else 'rejected' end;
  if new_status = 'rejected' then
    update public.family_loan_signatures set rejected_at = now()
      where loan_id = loan.id and user_id = p_user_id;
    if not found then
      raise exception using errcode = '22023', message = 'No eres firmante de este préstamo';
    end if;
  end if;
  update public.family_loans set status = new_status, closed_at = now() where id = loan.id;
  return new_status;
end;
$$;

create or replace function public.pay_family_loan(
  p_user_id uuid, p_loan_id uuid, p_account_id uuid, p_amount numeric, p_payment_id uuid,
  p_today date default (now() at time zone 'America/Bogota')::date
)
returns numeric -- lo que queda por pagar
language plpgsql set search_path = public, pg_temp
as $$
declare
  loan public.family_loans%rowtype;
  wallet public.accounts%rowtype;
  fund public.accounts%rowtype;
  remaining numeric;
  tx_id uuid;
begin
  select l.* into loan from public.family_loans l
    join public.profiles p on p.id = p_user_id and p.family_id = l.family_id
    where l.id = p_loan_id and l.borrower_id = p_user_id for update of l;
  if not found then
    raise exception using errcode = '22023', message = 'Solo quien recibió el préstamo puede abonar';
  end if;

  select loan.total + public.family_loan_late_interest(loan.id, p_today) - coalesce(sum(amount), 0)
    into remaining from public.family_loan_payments where loan_id = loan.id;
  if exists (select 1 from public.family_loan_payments
             where id = p_payment_id and loan_id = loan.id and amount = p_amount) then
    return remaining; -- reintento del mismo abono
  end if;

  if loan.status <> 'active' then
    raise exception using errcode = '22023', message = 'Este préstamo no está activo';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> trunc(p_amount) then
    raise exception using errcode = '22023', message = 'Escribe un monto válido, sin centavos';
  end if;
  if p_amount > remaining then
    raise exception using errcode = '22023', message = 'El abono supera lo que falta por pagar';
  end if;

  perform id from public.accounts where id in (p_account_id, loan.account_id) order by id for update;
  select * into wallet from public.accounts where id = p_account_id and family_id = loan.family_id
    and type = 'personal' and user_id = p_user_id and kind = 'cash';
  if not found then
    raise exception using errcode = '22023', message = 'Paga desde una cuenta personal tuya';
  end if;
  select * into fund from public.accounts where id = loan.account_id;

  insert into public.transactions
    (description, amount, type, account_id, target_account_id, user_id, family_id)
    values ('Abono a préstamo familiar: ' || loan.reason, p_amount, 'transfer',
      wallet.id, fund.id, p_user_id, loan.family_id)
    returning id into tx_id;
  update public.accounts set balance = coalesce(wallet.balance, 0) - p_amount where id = wallet.id;
  update public.accounts set balance = coalesce(fund.balance, 0) + p_amount where id = fund.id;
  insert into public.family_loan_payments (id, loan_id, user_id, account_id, amount, paid_on, transaction_id)
    values (p_payment_id, loan.id, p_user_id, wallet.id, p_amount, p_today, tx_id);
  if p_amount = remaining then
    update public.family_loans set status = 'paid', closed_at = now() where id = loan.id;
  end if;
  return remaining - p_amount;
end;
$$;

-- Editar o borrar estos movimientos desde el historial descuadraría el préstamo.
-- Security definer: debe ver el préstamo aunque quien edite no tenga permiso de leerlo.
create or replace function public.protect_family_loan_movements()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (tg_op = 'DELETE' or (new.amount, new.type, new.account_id, new.target_account_id, new.family_id)
        is distinct from (old.amount, old.type, old.account_id, old.target_account_id, old.family_id))
     and (exists (select 1 from public.family_loans where disbursement_transaction_id = old.id)
       or exists (select 1 from public.family_loan_payments where transaction_id = old.id))
     -- Al borrar la familia entera, sus préstamos y movimientos se van con ella.
     and exists (select 1 from public.families where id = old.family_id) then
    raise exception using errcode = '22023',
      message = 'Este movimiento pertenece a un préstamo familiar y no se puede cambiar';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create or replace trigger protect_family_loan_movements
before update or delete on public.transactions
for each row execute function public.protect_family_loan_movements();

-- ---------------------------------------------------------------------------
-- Abono a tarjeta con los datos del comprobante (OCR)
-- ---------------------------------------------------------------------------

-- Se quita la versión de 6 parámetros: con las dos, la llamada sería ambigua.
drop function if exists public.pay_credit_card(uuid, uuid, uuid, numeric, uuid, uuid);

create or replace function public.pay_credit_card(
  p_user_id uuid, p_card_id uuid, p_account_id uuid, p_amount numeric, p_payment_id uuid,
  p_reverse_payment_id uuid default null,
  p_description text default null, p_date timestamptz default null, p_details jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
-- The insert can invoke legacy balance triggers that use unqualified public tables.
set search_path = public, pg_temp
as $$
declare
  wallet public.accounts%rowtype;
  card public.accounts%rowtype;
  prior public.transactions%rowtype;
  reversed_id uuid;
  user_family uuid;
begin
  select family_id into user_family from public.profiles where id = p_user_id;
  if user_family is null or p_payment_id is null or p_card_id = p_account_id
     or p_amount is null or p_amount <= 0 or p_amount > 99999999999999.99
     or p_amount <> round(p_amount, 2) then
    raise exception using errcode = '22023', message = 'Abono inválido';
  end if;

  perform id from public.accounts
    where family_id = user_family and (type = 'joint' or user_id = p_user_id)
      and id in (p_account_id, p_card_id)
    order by id for update;
  select * into wallet from public.accounts where id = p_account_id and family_id = user_family
    and (type = 'joint' or user_id = p_user_id);
  select * into card from public.accounts where id = p_card_id and family_id = user_family
    and (type = 'joint' or user_id = p_user_id);
  if wallet.kind is distinct from 'cash' or card.kind is distinct from 'credit_card' then
    raise exception using errcode = '22023', message = 'Selecciona una cuenta y una tarjeta a las que tengas acceso';
  end if;

  if p_reverse_payment_id is not null then
    select * into prior from public.transactions where id = p_reverse_payment_id
      and is_card_payment and reverses_card_payment_id is null and family_id = user_family
      and account_id = wallet.id and target_account_id = card.id and amount = p_amount;
    if not found then
      raise exception using errcode = '22023', message = 'No se encontró el abono que quieres revertir';
    end if;
    select id into reversed_id from public.transactions where reverses_card_payment_id = prior.id;
    if found then
      return reversed_id;
    end if;

    insert into public.transactions
      (id, description, amount, type, account_id, target_account_id, user_id, family_id,
       is_card_payment, reverses_card_payment_id)
      values (p_payment_id, 'Reversión de pago de tarjeta', p_amount, 'transfer',
              p_card_id, p_account_id, p_user_id, user_family, true, prior.id);
    update public.accounts set balance = coalesce(wallet.balance, 0) + p_amount where id = wallet.id;
    return p_payment_id;
  end if;

  select * into prior from public.transactions where id = p_payment_id;
  if found then
    if prior.is_card_payment and prior.user_id = p_user_id and prior.account_id = p_account_id
       and prior.target_account_id = p_card_id and prior.amount = p_amount then
      return prior.id;
    end if;
    raise exception using errcode = '22023', message = 'El identificador ya pertenece a otro movimiento';
  end if;
  if p_amount > -card.card_balance then
    raise exception using errcode = '22023', message = 'El abono supera la deuda actual';
  end if;

  insert into public.transactions
    (id, description, amount, type, account_id, target_account_id, user_id, family_id, is_card_payment,
     date, category_id, receipt_url, merchant, source, image_hash)
    values (p_payment_id, coalesce(nullif(trim(p_description), ''), 'Pago de tarjeta'), p_amount, 'transfer',
            p_account_id, p_card_id, p_user_id, user_family, true,
            coalesce(p_date, now()), (p_details->>'category_id')::uuid, p_details->>'receipt_url',
            p_details->>'merchant', p_details->>'source', p_details->>'image_hash');

  -- Use the pre-payment balance whether or not a legacy trigger processed the transfer.
  update public.accounts set balance = coalesce(wallet.balance, 0) - p_amount where id = wallet.id;
  return p_payment_id;
end;
$$;

-- Solo el servidor puede ejecutar estas funciones.
do $$
declare
  fn regprocedure;
begin
  for fn in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      'family_loan_schedule', 'family_loan_late_interest', 'list_family_loans', 'create_family_loan',
      'sign_family_loan', 'decline_family_loan', 'pay_family_loan', 'pay_credit_card')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end $$;
revoke execute on function public.protect_family_loan_movements() from public, anon, authenticated;

commit;
