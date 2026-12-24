import { supabase } from "../supabaseClient.js";
import { verificar } from "./_helpers.js";

const SELECT_BASE =
  "id, nombre, monto, tipo, modo, pagado, activo, recurrente, frecuencia, " +
  "categoria_id, fecha, fecha_local, detalle, " +
  "categoria:categorias(nombre, color, icono, emoji)";

// Las personas llegan con la migración 010 y su icono con la 011. Si falta
// alguna, la consulta se repite con menos campos en vez de dejar la app sin
// datos.
const SELECTS = [
  `${SELECT_BASE}, persona_id, persona:personas(nombre, color, icono)`,
  `${SELECT_BASE}, persona_id, persona:personas(nombre, color)`,
  SELECT_BASE,
];
const FALTA_COLUMNA = new Set(["42703", "PGRST200", "PGRST204"]);
let nivel = 0;

// `armar` recibe las columnas y devuelve la consulta lista para ejecutar.
export async function consultarMovimientos(armar) {
  const usado = nivel;
  const resultado = await armar(SELECTS[usado]);
  if (resultado.error && usado < SELECTS.length - 1 && FALTA_COLUMNA.has(resultado.error.code)) {
    // Consultas en paralelo pueden fallar juntas: solo se baja un escalón.
    nivel = Math.max(nivel, usado + 1);
    return consultarMovimientos(armar);
  }
  return verificar(resultado);
}

export async function listarMovimientos({ desde, hasta, modo }) {
  return consultarMovimientos((columnas) =>
    supabase
      .from("movimientos")
      .select(columnas)
      .eq("modo", modo)
      .gte("fecha_local", desde)
      .lte("fecha_local", hasta)
      .order("fecha", { ascending: false })
  );
}

// Últimos movimientos agregados (por fecha de creación, no por la fecha del
// movimiento), sin acotar a un período.
export async function listarUltimosAgregados({ modo, limite = 5 }) {
  return consultarMovimientos((columnas) =>
    supabase
      .from("movimientos")
      .select(`${columnas}, created_at`)
      .eq("modo", modo)
      .order("created_at", { ascending: false })
      .limit(limite)
  );
}

export async function crearMovimiento({
  nombre,
  monto,
  tipo,
  modo,
  pagado = false,
  activo = true,
  categoria_id,
  fecha,
  detalle,
  recurrente = false,
  frecuencia = null,
  // Path del comprobante en Storage (subirComprobante), o null.
  imagen = null,
  // Persona a la que corresponde el gasto; null = la dueña de la cuenta. Sin
  // definir no se envía (la columna puede no existir todavía).
  persona_id,
}) {
  return consultarMovimientos((columnas) =>
    supabase
      .from("movimientos")
      .insert({
        imagen,
        nombre,
        monto,
        tipo,
        modo,
        pagado,
        activo,
        categoria_id,
        fecha,
        detalle,
        recurrente,
        frecuencia,
        ...(persona_id !== undefined ? { persona_id } : {}),
      })
      .select(columnas)
      .single()
  );
}

// Busca un movimiento existente con el mismo comercio, monto y fecha/hora
// exactos — usado para detectar comprobantes cargados dos veces.
export async function buscarMovimientoDuplicado({ modo, nombre, monto, fecha }) {
  return consultarMovimientos((columnas) =>
    supabase
      .from("movimientos")
      .select(columnas)
      .eq("modo", modo)
      .eq("monto", monto)
      .eq("fecha", fecha)
      .ilike("nombre", nombre.trim())
      .limit(1)
      .maybeSingle()
  );
}

export async function actualizarMovimiento(id, cambios) {
  return consultarMovimientos((columnas) =>
    supabase.from("movimientos").update(cambios).eq("id", id).select(columnas).single()
  );
}

export async function eliminarMovimiento(id) {
  return verificar(await supabase.from("movimientos").delete().eq("id", id));
}
