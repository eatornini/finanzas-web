-- 011 — Personas: icono, orden y apariencia de "Yo".
-- Correr una sola vez en el SQL Editor de Supabase, después de la 010. Solo
-- agrega columnas: no modifica personas ni movimientos existentes.

alter table personas
  add column if not exists icono text,
  add column if not exists orden integer not null default 0,
  -- Fila que solo guarda el color y el icono de "Yo". Los gastos propios
  -- siguen teniendo persona_id null.
  add column if not exists es_yo boolean not null default false;
create unique index if not exists personas_un_solo_yo_idx
  on personas (user_id) where es_yo;

-- Que la API reconozca las columnas nuevas de inmediato.
notify pgrst, 'reload schema';
