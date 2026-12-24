import { supabase } from "../supabaseClient.js";
import { verificar } from "./_helpers.js";
import { YO_DEFECTO } from "../logic/personas.js";

// La tabla la crea la migración 010 y la 011 le agrega icono, orden y es_yo.
// La app funciona sin ellas: sin la 010 no hay personas; sin la 011 no hay
// iconos, orden ni apariencia propia para "Yo".
const TABLA_AUSENTE = new Set(["PGRST205", "42P01"]);
const COLUMNA_AUSENTE = new Set(["42703", "PGRST204"]);
const BASE = "id, nombre, color, archivada";
let completa = true;
let filaYo = null;

const columnas = () => (completa ? `${BASE}, icono, orden, es_yo` : BASE);

// true si se pueden guardar iconos y orden. Válido después de listarPersonas.
export function personasConIcono() {
  return completa;
}

// "Yo" con el color y el icono elegidos. Válido después de listarPersonas.
export function datosYo() {
  return {
    ...YO_DEFECTO,
    ...(filaYo ? { color: filaYo.color || YO_DEFECTO.color, icono: filaYo.icono } : {}),
  };
}

// Todas las personas menos "Yo", con las archivadas al final, o null si la
// tabla no existe.
export async function listarPersonas() {
  // Se recuerda qué se pidió: otra carga en paralelo puede cambiar `completa`.
  const pedidaCompleta = completa;
  let consulta = supabase.from("personas").select(columnas()).order("archivada");
  if (pedidaCompleta) consulta = consulta.order("orden");
  const resultado = await consulta.order("created_at");
  if (resultado.error && TABLA_AUSENTE.has(resultado.error.code)) return null;
  if (resultado.error && pedidaCompleta && COLUMNA_AUSENTE.has(resultado.error.code)) {
    completa = false;
    return listarPersonas();
  }
  const filas = await verificar(resultado);
  filaYo = filas.find((p) => p.es_yo) || null;
  return filas.filter((p) => !p.es_yo);
}

export async function crearPersona({ nombre, color, icono = null, orden = 0, archivada = false }) {
  return verificar(
    await supabase
      .from("personas")
      .insert({ nombre, color, archivada, ...(completa ? { icono, orden } : {}) })
      .select(columnas())
      .single()
  );
}

export async function actualizarPersona(id, cambios) {
  return verificar(
    await supabase.from("personas").update(cambios).eq("id", id).select(columnas()).single()
  );
}

// "Yo" no tiene fila hasta que se personaliza. Esa fila solo guarda su
// apariencia: los gastos propios siguen sin persona_id.
export async function guardarYo({ color, icono }) {
  filaYo = filaYo
    ? await actualizarPersona(filaYo.id, { color, icono })
    : await verificar(
        await supabase
          .from("personas")
          .insert({ nombre: YO_DEFECTO.nombre, color, icono, es_yo: true })
          .select(columnas())
          .single()
      );
  return datosYo();
}

export async function contarGastosPersona(id) {
  const { count, error } = await supabase
    .from("movimientos")
    .select("id", { count: "exact", head: true })
    .eq("persona_id", id);
  if (error) throw error;
  return count ?? 0;
}

export async function eliminarPersona(id) {
  return verificar(await supabase.from("personas").delete().eq("id", id));
}
