-- Hace privado el almacén de comprobantes.
--
-- ORDEN: aplícala DESPUÉS de desplegar la versión de la app que abre los
-- comprobantes con enlaces temporales (GET /transactions/{id}/receipt).
-- Si se aplica antes, los comprobantes dejan de verse hasta ese despliegue.
--
-- No borra ni mueve archivos. Para deshacerla: el mismo update con `true`.
-- Los enlaces «Ver» de los PDF exportados antes de este cambio dejan de abrir.

do $$
begin
  -- El esquema `storage` solo existe en Supabase, no en las bases de prueba.
  if to_regclass('storage.buckets') is not null then
    update storage.buckets set public = false where id = 'receipts';
  end if;
end $$;
