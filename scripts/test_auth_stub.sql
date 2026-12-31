-- Stub mínimo del esquema `auth` de Supabase, solo para pruebas locales.
create schema if not exists auth;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role bypassrls; end if;
end $$;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb default '{}'::jsonb
);

create or replace function auth.role() returns text
  language sql stable as
$$
  select 'authenticated'
$$;

create or replace function auth.uid() returns uuid
  language sql stable as
$$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

-- Supabase da acceso a estos roles a cada tabla nueva de `public`; aquí igual, para que las
-- pruebas de permisos partan de lo mismo que producción.
grant usage on schema auth, public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
