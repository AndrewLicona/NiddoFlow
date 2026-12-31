-- Cierra el acceso directo a los datos desde el navegador.
--
-- Las políticas «Allow all for authenticated» dejaban que cualquier usuario con sesión
-- leyera y cambiara los datos de TODAS las familias usando la clave pública de Supabase.
-- La app no lo necesita: lee y escribe a través del servidor, que usa `service_role` y
-- comprueba la familia. Desde el navegador solo queda lo que la app usa:
--   * leer el perfil propio y marcar la bienvenida como vista;
--   * subir un comprobante (abrirlo pasa por el servidor, con un enlace temporal).
--
-- ORDEN: aplícala DESPUÉS de desplegar la versión que consulta las invitaciones con
-- GET /families/invite/{code}. Si se aplica antes, los enlaces de invitación salen como
-- no válidos hasta ese despliegue.
--
-- No borra ni cambia datos.

begin;

do $$
declare
  t record;
begin
  for t in select tablename from pg_policies
           where schemaname = 'public' and policyname = 'Allow all for authenticated'
  loop
    execute format('drop policy "Allow all for authenticated" on public.%I', t.tablename);
  end loop;
end $$;

revoke all on all tables in schema public from anon, authenticated;

-- Existe en producción, pero faltaba en los scripts.
alter table public.profiles add column if not exists onboarding_completed boolean default false;
-- Sin permiso para cambiar `family_id`: con él, cualquiera entraría en otra familia.
grant select, update (onboarding_completed) on public.profiles to authenticated;
drop policy if exists "Read own profile" on public.profiles;
create policy "Read own profile" on public.profiles for select to authenticated
  using (id = (select auth.uid()));
drop policy if exists "Update own profile" on public.profiles;
create policy "Update own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Estas ya tenían reglas por familia y solo permiten leer.
grant select on public.family_loans, public.family_loan_signatures, public.family_loan_payments,
  public.payment_receipts, public.payment_receipt_signatures to authenticated;

-- El almacén ya es privado, pero estas reglas dejaban listar, abrir, cambiar y borrar
-- cualquier comprobante. El esquema `storage` solo existe en Supabase.
do $$
begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists "Public Access" on storage.objects;
    drop policy if exists "Auth Update" on storage.objects;
    drop policy if exists "Auth Delete" on storage.objects;
    drop policy if exists "Auth Upload" on storage.objects;
    create policy "Auth Upload" on storage.objects for insert to authenticated
      with check (bucket_id = 'receipts');
  end if;
end $$;

commit;
