import { supabase } from "../supabaseClient.js";
import { verificar } from "./_helpers.js";

// La tabla la crea la migración 010. Sin ella estos códigos significan "no
// existe" y la app sigue funcionando sin la función de personas.
const TABLA_AUSENTE = new Set(["PGRST205", "42P01"]);

// Todas las personas, incluidas las archivadas (van al final), o null si la
// migración todavía no se ejecutó.
export async function listarPersonas() {
  const resultado = await supabase
    .from("personas")
    .select("id, nombre, color, archivada")
    .order("archivada")
    .order("created_at");
  if (resultado.error && TABLA_AUSENTE.has(resultado.error.code)) return null;
  return verificar(resultado);
}

export async function crearPersona({ nombre, color, archivada = false }) {
  return verificar(
    await supabase
      .from("personas")
      .insert({ nombre, color, archivada })
      .select("id, nombre, color, archivada")
      .single()
  );
}

export async function actualizarPersona(id, cambios) {
  return verificar(
    await supabase
      .from("personas")
      .update(cambios)
      .eq("id", id)
      .select("id, nombre, color, archivada")
      .single()
  );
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
