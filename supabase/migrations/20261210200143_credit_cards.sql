begin;

alter table public.accounts
  add column if not exists kind text not null default 'cash' check (kind in ('cash', 'credit_card')),
  add column if not exists credit_limit numeric(16,2) check (credit_limit > 0),
  add column if not exists statement_day smallint check (statement_day between 1 and 31),
  add column if not exists payment_day smallint check (payment_day between 1 and 31),
  add column if not exists card_balance numeric not null default 0;

alter table public.transactions add column if not exists is_card_payment boolean not null default false;
alter table public.transactions add column if not exists reverses_card_payment_id uuid references public.transactions(id);
create unique index if not exists transactions_card_payment_reversal_idx
  on public.transactions (reverses_card_payment_id) where reverses_card_payment_id is not null;

create schema if not exists niddoflow_private;
revoke all on schema niddoflow_private from public;
grant usage on schema niddoflow_private to authenticated;

create or replace function niddoflow_private.card_activity_allowed(p_origin uuid, p_target uuid, p_write boolean)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and (
    not exists (select 1 from public.accounts a where a.id in (p_origin, p_target) and a.kind = 'credit_card')
    or (not p_write and not exists (
      select 1 from public.accounts a
      where a.id in (p_origin, p_target) and not exists (
        select 1 from public.profiles p where p.id = auth.uid() and p.family_id = a.family_id
          and (a.type = 'joint' or a.user_id = p.id)
      )
    ))
  );
$$;
revoke execute on function niddoflow_private.card_activity_allowed(uuid, uuid, boolean) from public, anon;
grant execute on function niddoflow_private.card_activity_allowed(uuid, uuid, boolean) to authenticated;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'accounts' and policyname = 'Read accessible credit cards') then
    create policy "Read accessible credit cards" on public.accounts as restrictive for select to authenticated
      using (kind = 'cash' or (family_id = (select family_id from public.profiles where id = auth.uid())
        and (type = 'joint' or user_id = auth.uid())));
    create policy "Create cash accounts directly" on public.accounts as restrictive for insert to authenticated
      with check (kind = 'cash' and card_balance = 0 and credit_limit is null and statement_day is null and payment_day is null);
    create policy "Update cash accounts directly" on public.accounts as restrictive for update to authenticated
      using (kind = 'cash') with check (kind = 'cash' and card_balance = 0 and credit_limit is null and statement_day is null and payment_day is null);
    create policy "Delete cash accounts directly" on public.accounts as restrictive for delete to authenticated using (kind = 'cash');
    create policy "Read accessible card activity" on public.transactions as restrictive for select to authenticated
      using (niddoflow_private.card_activity_allowed(account_id, target_account_id, false));
    create policy "Create ordinary movements directly" on public.transactions as restrictive for insert to authenticated
      with check (not is_card_payment and reverses_card_payment_id is null
        and niddoflow_private.card_activity_allowed(account_id, target_account_id, true));
    create policy "Update ordinary movements directly" on public.transactions as restrictive for update to authenticated
      using (niddoflow_private.card_activity_allowed(account_id, target_account_id, true))
      with check (not is_card_payment and reverses_card_payment_id is null
        and niddoflow_private.card_activity_allowed(account_id, target_account_id, true));
    create policy "Delete ordinary movements directly" on public.transactions as restrictive for delete to authenticated
      using (niddoflow_private.card_activity_allowed(account_id, target_account_id, true));
  end if;
end $$;

create or replace function public.track_credit_card_activity()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  previous public.transactions%rowtype;
  next_row public.transactions%rowtype;
  origin_kind text;
  destination_kind text;
begin
  if tg_op <> 'INSERT' then
    previous := old;
  end if;
  if tg_op <> 'DELETE' then
    next_row := new;
    select kind into origin_kind from public.accounts where id = next_row.account_id;
    select kind into destination_kind from public.accounts where id = next_row.target_account_id;
  end if;

  if previous.is_card_payment then
    raise exception using errcode = '22023', message = 'El abono está registrado en el historial de la tarjeta';
  end if;

  if next_row.is_card_payment then
    if tg_op <> 'INSERT' or current_user <> 'service_role' or next_row.type <> 'transfer' then
      raise exception using errcode = '22023', message = 'Usa la opción Pagar tarjeta';
    end if;
    if next_row.reverses_card_payment_id is null then
      update public.accounts set card_balance = card_balance + next_row.amount
        where id = next_row.target_account_id and kind = 'credit_card';
    else
      update public.accounts set card_balance = card_balance - next_row.amount
        where id = next_row.account_id and kind = 'credit_card';
    end if;
    return null;
  end if;

  if destination_kind = 'credit_card' or (origin_kind = 'credit_card' and next_row.type <> 'expense') then
    raise exception using errcode = '22023', message = 'Registra las compras como gastos y los abonos desde Pagar tarjeta';
  end if;

  if origin_kind = 'credit_card' and (
    next_row.amount <= 0 or next_row.amount > 99999999999999.99 or
    not exists (
      select 1 from public.accounts a join public.profiles p on p.id = next_row.user_id
      where a.id = next_row.account_id and a.family_id = next_row.family_id
        and p.family_id = a.family_id and (a.type = 'joint' or a.user_id = p.id)
        and (auth.uid() is null or auth.uid() = p.id)
    )
  ) then
    raise exception using errcode = '22023', message = 'Compra o tarjeta inválida';
  end if;

  if previous.type = 'expense' or next_row.type = 'expense' then
    perform id from public.accounts
      where kind = 'credit_card' and id in (previous.account_id, next_row.account_id)
      order by id for update;
    update public.accounts
      set card_balance = card_balance
        + case when id = previous.account_id and previous.type = 'expense' then previous.amount else 0 end
        - case when id = next_row.account_id and next_row.type = 'expense' then next_row.amount else 0 end
      where kind = 'credit_card' and id in (previous.account_id, next_row.account_id);
  end if;
  return null;
end;
$$;

revoke execute on function public.track_credit_card_activity() from public, anon, authenticated;

create or replace trigger track_credit_card_activity
after insert or update or delete on public.transactions
for each row execute function public.track_credit_card_activity();

create or replace function public.pay_credit_card(
  p_user_id uuid, p_card_id uuid, p_account_id uuid, p_amount numeric, p_payment_id uuid,
  p_reverse_payment_id uuid default null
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
    (id, description, amount, type, account_id, target_account_id, user_id, family_id, is_card_payment)
    values (p_payment_id, 'Pago de tarjeta', p_amount, 'transfer',
            p_account_id, p_card_id, p_user_id, user_family, true);

  -- Use the pre-payment balance whether or not a legacy trigger processed the transfer.
  update public.accounts set balance = coalesce(wallet.balance, 0) - p_amount where id = wallet.id;
  return p_payment_id;
end;
$$;

revoke execute on function public.pay_credit_card(uuid, uuid, uuid, numeric, uuid, uuid) from public, anon, authenticated;
grant execute on function public.pay_credit_card(uuid, uuid, uuid, numeric, uuid, uuid) to service_role;

commit;
