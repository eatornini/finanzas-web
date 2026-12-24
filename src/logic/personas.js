// Personas a las que corresponde un gasto. "Yo" no es una fila de la tabla:
// un gasto sin persona_id es propio, así los gastos anteriores a esta función
// (y los que entran por importación) quedan a nombre de la persona dueña de
// la cuenta sin tener que migrarlos.
export const YO = "yo";
export const NOMBRE_YO = "Yo";
export const YO_DEFECTO = { nombre: NOMBRE_YO, color: "var(--acento-texto)", icono: null };

export function clavePersona(m) {
  return m.persona_id || YO;
}

// Agrupa los gastos por persona, de mayor a menor. Ignora los ingresos.
// `yo`: apariencia de los gastos propios.
export function agruparGastosPorPersona(movimientos, yo = YO_DEFECTO) {
  const grupos = new Map();
  for (const m of movimientos) {
    if (m.tipo !== "gasto") continue;
    const clave = clavePersona(m);
    const g = grupos.get(clave) || {
      clave,
      nombre: clave === YO ? yo.nombre : m.persona?.nombre || "Persona",
      color: clave === YO ? yo.color : m.persona?.color || "#8a8f98",
      icono: (clave === YO ? yo.icono : m.persona?.icono) || null,
      total: 0,
      cantidad: 0,
    };
    g.total += Number(m.monto) || 0;
    g.cantidad += 1;
    grupos.set(clave, g);
  }
  return [...grupos.values()].sort((a, b) => b.total - a.total);
}

export function normalizarNombrePersona(nombre) {
  return String(nombre || "").trim().replace(/\s+/g, " ");
}

// Mensaje de error si el nombre no sirve, o null si está bien. `personas` son
// las existentes sin contar la que se está editando.
export function errorNombrePersona(nombre, personas = []) {
  const limpio = normalizarNombrePersona(nombre);
  if (!limpio) return "Escribe un nombre.";
  const clave = limpio.toLowerCase();
  if (clave === NOMBRE_YO.toLowerCase()) return "“Yo” ya existe: es la opción por defecto.";
  const repetida = personas.find((p) => normalizarNombrePersona(p.nombre).toLowerCase() === clave);
  if (repetida) {
    return repetida.archivada
      ? "Esa persona está archivada. Puedes restaurarla en Categorías > Personas."
      : "Ya tienes una persona con ese nombre.";
  }
  return null;
}
