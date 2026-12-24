-- 010 — Personas: a quién corresponde cada gasto.
-- Correr una sola vez en el SQL Editor de Supabase. No modifica montos ni
-- categorías: los gastos existentes quedan sin persona, que significa "Yo".

create table if not exists personas (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  nombre     text not null check (length(trim(nombre)) between 1 and 40),
  color      text,
  -- Una persona con gastos se archiva en vez de borrarse: deja de ofrecerse
  -- al agregar, pero conserva su historial.
  archivada  boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists personas_user_nombre_idx
  on personas (user_id, lower(trim(nombre)));

alter table personas enable row level security;
drop policy if exists "propios" on personas;
create policy "propios" on personas for all
  using      (user_id = auth.uid() and (select esta_activo(auth.uid())))
  with check (user_id = auth.uid() and (select esta_activo(auth.uid())));
grant select, insert, update, delete on personas to authenticated;

-- null = "Yo" (la persona dueña de la cuenta).
alter table movimientos
  add column if not exists persona_id uuid references personas on delete set null;
create index if not exists movimientos_persona_idx on movimientos (persona_id);

-- La persona de un movimiento tiene que ser del mismo usuario (mismo criterio
-- que movimientos_categoria_mismo_usuario).
create or replace function movimientos_persona_mismo_usuario()
returns trigger
language plpgsql
as $$
begin
  if new.persona_id is not null and not exists (
    select 1 from personas p
    where p.id = new.persona_id and p.user_id = new.user_id
  ) then
    raise exception 'La persona % no pertenece al usuario del movimiento (%).',
      new.persona_id, new.user_id
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_movimientos_persona_usuario on movimientos;
create trigger trg_movimientos_persona_usuario
  before insert or update of persona_id, user_id on movimientos
  for each row execute function movimientos_persona_mismo_usuario();

-- "Familia" viene creada, para los gastos compartidos.
create or replace function sembrar_persona_familia()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into personas (user_id, nombre, color)
  values (new.id, 'Familia', '#8e4ec6')
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists trg_perfiles_persona_familia on perfiles;
create trigger trg_perfiles_persona_familia
  after insert on perfiles
  for each row execute function sembrar_persona_familia();

insert into personas (user_id, nombre, color)
select p.id, 'Familia', '#8e4ec6' from perfiles p
on conflict do nothing;

-- Copiar mes estimado: igual que en 008, conservando la persona.
create or replace function copiar_mes_estimado(p_desde date)
returns integer
language plpgsql as $$
declare
  v_desde_origen  date := date_trunc('month', p_desde)::date;
  v_hasta_origen  date := (date_trunc('month', p_desde) + interval '1 month - 1 day')::date;
  v_desde_destino date := (date_trunc('month', p_desde) + interval '1 month')::date;
  v_hasta_destino date := (date_trunc('month', v_desde_destino) + interval '1 month - 1 day')::date;
  v_n integer;
begin
  delete from movimientos
  where user_id = auth.uid()
    and modo = 'estimado'
    and fecha_local between v_desde_destino and v_hasta_destino;

  insert into movimientos
    (nombre, monto, tipo, modo, pagado, activo, categoria_id, persona_id, fecha, detalle, recurrente, frecuencia)
  select
    siguiente_cuota(nombre),
    case when recurrente then monto else 0 end,
    tipo,
    modo,
    false,
    true,
    categoria_id, persona_id,
    (v_desde_destino::timestamp + (fecha at time zone 'America/Santiago')::time)
      at time zone 'America/Santiago',
    siguiente_cuota(detalle),
    recurrente,
    frecuencia
  from movimientos
  where user_id = auth.uid()
    and modo = 'estimado'
    and fecha_local between v_desde_origen and v_hasta_origen
    and not cuota_terminada(nombre)
    and not cuota_terminada(detalle);

  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Que la API reconozca la tabla y la columna nuevas de inmediato.
notify pgrst, 'reload schema';
