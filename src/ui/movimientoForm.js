import { el, limpiar } from "./dom.js";
import { montarModal } from "./modal.js";
import { crearMovimiento, actualizarMovimiento, buscarMovimientoDuplicado } from "../data/movimientos.js";
import { usoCategorias, sugerenciasComercio, categoriaPorComercio } from "../data/rpc.js";
import { abrirCategoriaForm } from "./categoriaForm.js";
import { listarPersonas } from "../data/personas.js";
import { NOMBRE_YO, COLOR_YO } from "../logic/personas.js";
import { abrirPersonaForm } from "./personaForm.js";
import { puntoPersona } from "./personasSeccion.js";
import { formatoCLP, parseCLP } from "../logic/dinero.js";
import { nodoIconoCategoria } from "./iconoCategoria.js";
import {
  camaraIcono,
  cerrarIcono,
  chevronAbajo,
  mas,
  lapiz,
  flechaAbajoCirculo,
  flechaArribaCirculo,
  flechaDer,
  etiquetaIcono,
  notaIcono,
  calendarioIcono,
  tiendaIcono,
  dolarCirculoIcono,
  lupaIcono,
  check,
  listaIcono,
  usuariosIcono,
} from "./iconos.js";
import { subirComprobante, urlComprobante, eliminarComprobante } from "../data/storage.js";
import { reconocerImagen, reconocerImagenAlterno, precalentarOcr } from "../ocr/tesseractWorker.js";
import { invertirImagen, esImagenOscura } from "../ocr/invertirImagen.js";
import { construirBloques } from "../ocr/construirBloques.js";
import { analizarComprobante } from "../ocr/ocrManager.js";
import { mostrarOverlayCarga } from "./overlayCarga.js";
import { sesionActual } from "../auth.js";

const FRECUENCIAS = [
  ["mensual", "Mensual"],
  ["bimestral", "Bimestral"],
  ["trimestral", "Trimestral"],
  ["anual", "Anual"],
];

// Igual que formatoCLP pero sin el "$" — para el campo de monto rediseñado,
// que muestra el símbolo aparte (.input-monto-simbolo).
function formatoMontoCampo(n) {
  return formatoCLP(n).replace("$", "");
}

// ISO (con hora) -> valor para <input type="datetime-local"> en hora local.
function isoAInputLocal(iso) {
  const d = iso ? new Date(iso) : new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(
    d.getMinutes()
  )}`;
}

// OCR de un comprobante suelto (pantalla de pago/transferencia). Devuelve
// { resultado, lineas, debugSecciones }; lanza si ningún intento pudo leer.
// Lo usan el formulario (un comprobante) y el importador (varios a la vez).
export async function leerComprobante(file) {
  // Texto de cada intento de OCR, etiquetado — se muestra solo si al final
  // falta un campo, para poder mandar el detalle de qué reconoció cada
  // intento en vez de solo "no funcionó".
  const debugSecciones = [];
  // Un monto "dudoso" (el parser no lo encontró junto a una etiqueta
  // de monto ni con "$", solo tomó el primer número suelto) cuenta como
  // faltante para los reintentos, y un monto confiable de un reintento
  // le gana. Ver extractMontoAdivinado en transferenciaParser.js.
  // `montoAusente` (detalle BCI sin etiqueta de monto) también reintenta:
  // el "$4.100" de la fila del movimiento puede aparecer con otro PSM.
  const faltaMonto = (r) => !r.monto || r.montoDudoso;
  const mejorMonto = (actual, otro) =>
    otro.monto && (!actual.monto || (actual.montoDudoso && !otro.montoDudoso));

  // Intentos en orden; cada uno corre SOLO si los anteriores no dieron un
  // monto confiable (correrlos siempre multiplicaría la espera), y
  // completa lo que falte sin pisar lo que un intento previo ya encontró.
  // - PSM 11: modo principal (ver tesseractWorker.js).
  // - PSM 3: PSM 11 a veces igual descarta el bloque del monto (grande y
  //   aislado).
  // - Invertido: capturas con tema oscuro (texto claro sobre fondo
  //   oscuro) a veces pierden el monto en ambos PSM; la misma captura en
  //   tema claro sí se lee. Se invierte (blanco<->negro) y se usa PSM 11.
  //   Si la imagen ya se detecta oscura, este intento pasa a ser el
  //   primero: ahorra dos pasadas que en ese caso suelen fallar.
  const intentos = [
    { etiqueta: "PSM 11", leer: () => reconocerImagen(file) },
    { etiqueta: "PSM 3", leer: () => reconocerImagenAlterno(file) },
    { etiqueta: "invertido", leer: async () => reconocerImagen(await invertirImagen(file)) },
  ];
  const oscura = await esImagenOscura(file).catch(() => false);
  if (oscura) intentos.unshift(intentos.pop());

  let resultado = null;
  let lineas = [];
  for (const [i, intento] of intentos.entries()) {
    if (resultado && !faltaMonto(resultado)) break;
    const titulo = `— Intento ${i + 1} (${intento.etiqueta})`;
    let leido;
    try {
      leido = construirBloques(await intento.leer());
    } catch (e) {
      debugSecciones.push(`${titulo} — falló: ${e?.message || e} —`);
      continue;
    }
    const r = analizarComprobante({ lineas: leido.lineas, bloques: leido.bloques });
    debugSecciones.push(
      `${titulo} — monto:${r.monto ?? "?"} fecha:${
        r.fecha ? r.fecha.toISOString() : "?"
      } —\n${leido.lineas.map((l) => l.text).join("\n")}`
    );
    if (!resultado) {
      resultado = r;
      lineas = leido.lineas;
    } else if (mejorMonto(resultado, r)) {
      resultado = {
        ...resultado,
        monto: r.monto,
        montoDudoso: r.montoDudoso,
        montoAusente: false,
        comercio: resultado.comercio ?? r.comercio,
        fecha: resultado.fecha ?? r.fecha,
      };
      lineas = leido.lineas;
    }
  }
  if (!resultado) throw new Error(debugSecciones.join("\n"));
  return { resultado, lineas, debugSecciones };
}

// Lee una imagen del portapapeles del sistema, si hay una y el navegador
// deja. Devuelve un File listo para el pipeline de OCR, o null si no hay
// imagen, no hay permiso, o la API no está disponible (Safari y varios
// WebViews de Android no soportan navigator.clipboard.read() con
// imágenes) — en cualquiera de esos casos, quien llama cae al selector de
// archivo normal, así que acá no hace falta distinguir el motivo del fallo.
export async function leerImagenPortapapeles() {
  if (!navigator.clipboard || !navigator.clipboard.read) return null;
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const tipoImagen = item.types.find((t) => t.startsWith("image/"));
      if (!tipoImagen) continue;
      const blob = await item.getType(tipoImagen);
      const extension = tipoImagen.split("/")[1] || "png";
      return new File([blob], `comprobante-portapapeles.${extension}`, { type: blob.type });
    }
  } catch {
    // Sin permiso, portapapeles vacío/sin imagen, o gesto de usuario ya
    // consumido — todos caen al selector de archivo normal.
  }
  return null;
}

function formatoFechaHoraLegible(iso) {
  return new Date(iso).toLocaleString("es-CL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Pregunta qué hacer ante un movimiento ya existente con el mismo comercio,
// monto y fecha/hora (comprobante cargado dos veces). Devuelve una promesa
// que resuelve a "reemplazar" | "agregar" | "cancelar" — cerrar el modal de
// cualquier otra forma (X, click afuera, Escape) cuenta como "cancelar".
function confirmarDuplicado(duplicado) {
  return new Promise((resolve) => {
    let resuelto = false;
    function resolver(valor) {
      if (resuelto) return;
      resuelto = true;
      resolve(valor);
      cerrar();
    }
    const btnCancelar = el("button", { type: "button", class: "boton--secundario" }, [
      el("span", { text: "Cancelar" }),
    ]);
    const btnAgregar = el("button", { type: "button", class: "boton--secundario" }, [
      el("span", { text: "Agregar de todas formas" }),
    ]);
    const btnReemplazar = el("button", { type: "button", class: "boton--primario" }, [
      el("span", { text: "Reemplazar" }),
    ]);
    btnCancelar.addEventListener("click", () => resolver("cancelar"));
    btnAgregar.addEventListener("click", () => resolver("agregar"));
    btnReemplazar.addEventListener("click", () => resolver("reemplazar"));
    const cuerpo = el("div", { class: "confirmacion-duplicado" }, [
      el("p", { text: "Ya hay un movimiento con el mismo comercio, monto y fecha:" }),
      el("p", { class: "confirmacion-duplicado-detalle" }, [
        el("strong", { text: duplicado.nombre }),
        el("span", {
          text: ` — ${formatoCLP(duplicado.monto)} — ${formatoFechaHoraLegible(duplicado.fecha)}`,
        }),
      ]),
      el("p", { text: "¿Reemplazar el anterior, agregarlo de todas formas o cancelar?" }),
    ]);
    const { cerrar } = montarModal({
      titulo: "Posible comprobante duplicado",
      icono: notaIcono,
      contenido: cuerpo,
      acciones: [btnCancelar, btnAgregar, btnReemplazar],
      onCerrar: () => resolver("cancelar"),
    });
  });
}

export function abrirMovimientoForm({
  modo,
  categorias,
  movimiento = null,
  valoresIniciales = null,
  archivoInicial = null,
  // Tipo con el que abre un alta (la pestaña activa de Movimientos).
  tipoInicial = "gasto",
  onGuardado,
  // Alta masiva (capturas del banco): si se pasa, el alta muestra el acceso
  // "Importar varios", que cierra este formulario y abre el importador.
  onImportar = null,
  // Varios comprobantes elegidos de una vez en "Escanear comprobante": si se
  // pasa, recibe (archivos, tipo) y este formulario se cierra.
  onEscanearVarios = null,
  // Recibe el movimiento tal como va quedando mientras se completa el
  // formulario (con `id` si es una edición), y null si se cierra sin guardar.
  onVistaPrevia = null,
}) {
  // El motor OCR se inicializa en segundo plano mientras el usuario completa
  // el formulario o busca la imagen, no recién al cargar el comprobante.
  precalentarOcr();
  const edicion = Boolean(movimiento);
  const esEstimado = modo === "estimado";
  // valoresIniciales (de un OCR previo) solo prellena en alta, nunca pisa una edición.
  const inicial = edicion ? null : valoresIniciales;

  let tipoActual = movimiento?.tipo || tipoInicial;
  let categoriaId = movimiento?.categoria_id || null;
  // Persona a la que corresponde el gasto; null = "Yo".
  let personaId = movimiento?.persona_id || null;

  const error = el("p", { class: "error", role: "alert" });

  const nombre = el("input", {
    id: "mov-nombre",
    required: "true",
    autocomplete: "off",
    "aria-label": "Comercio",
    placeholder: "Ej. Supermercado, Uber, Starbucks…",
    value: movimiento?.nombre || inicial?.comercio || "",
  });
  const sugerencias = el("datalist", { id: "mov-nombre-sugerencias" });
  nombre.setAttribute("list", "mov-nombre-sugerencias");

  const monto = el("input", {
    id: "mov-monto",
    inputmode: "numeric",
    "aria-label": "Monto",
    placeholder: "0",
    value: movimiento
      ? formatoMontoCampo(movimiento.monto)
      : inicial?.monto
      ? formatoMontoCampo(inicial.monto)
      : "",
  });
  monto.addEventListener("input", () => {
    const n = parseCLP(monto.value);
    monto.value = Number.isFinite(n) ? formatoMontoCampo(n) : "";
    actualizarBotones();
  });

  // Toggle Gasto/Ingreso (antes <select id="mov-tipo">). tipoActual sigue
  // siendo la única fuente de verdad; se conserva el mismo reseteo de
  // categoría al cambiar de tipo.
  const btnTipoGasto = el("button", { type: "button" }, [
    flechaAbajoCirculo(),
    el("span", { text: "Gasto" }),
  ]);
  const btnTipoIngreso = el("button", { type: "button" }, [
    flechaArribaCirculo(),
    el("span", { text: "Ingreso" }),
  ]);
  function sincronizarTipo() {
    btnTipoGasto.classList.toggle("activo", tipoActual === "gasto");
    btnTipoIngreso.classList.toggle("activo", tipoActual === "ingreso");
  }
  function elegirTipo(t) {
    if (tipoActual === t) return;
    tipoActual = t;
    categoriaId = null;
    sincronizarTipo();
    sincronizarPersona();
    cargarUso(); // repinta: placeholder y luego el orden definitivo
    actualizarSelectorCategoria();
    actualizarBotones();
  }
  btnTipoGasto.addEventListener("click", () => elegirTipo("gasto"));
  btnTipoIngreso.addEventListener("click", () => elegirTipo("ingreso"));
  sincronizarTipo();
  const selectorTipoMov = el("div", { class: "selector-tipo mov-tipo-toggle" }, [
    btnTipoGasto,
    btnTipoIngreso,
  ]);

  const fecha = el("input", {
    id: "mov-fecha",
    type: "datetime-local",
    value: isoAInputLocal(movimiento?.fecha || inicial?.fecha?.toISOString()),
  });
  const detalle = el("input", {
    id: "mov-detalle",
    placeholder: "Ej. Almuerzo con amigos…",
    value: movimiento?.detalle || inicial?.detalle || "",
  });

  // --- Comprobante (imagen + OCR) ---
  let archivoComprobante = archivoInicial;
  let imagenEliminada = false;
  let fechaTocada = false;
  const imagenExistente = movimiento?.imagen || null;

  fecha.addEventListener("input", () => {
    fechaTocada = true;
  });

  const previewImg = el("img", { class: "comprobante-preview", alt: "Comprobante", hidden: "true" });
  const estadoOcr = el("p", { class: "comprobante-estado" });
  // Panel de debug: se muestra solo cuando el OCR no logra extraer la
  // fecha, para que la persona pueda expandirlo y mandarnos una captura con
  // el texto crudo que reconoció Tesseract en su teléfono — sin eso no hay
  // forma de saber por qué el regex de fecha no matcheó en ese comprobante
  // puntual.
  const debugOcrTexto = el("pre", { class: "comprobante-debug-texto" });
  const debugOcr = el("details", { class: "comprobante-debug", hidden: "true" }, [
    el("summary", { text: "Ver texto reconocido por el OCR" }),
    debugOcrTexto,
  ]);
  // En alta, con onEscanearVarios, el selector acepta varias imágenes: una
  // sola sigue el flujo normal (OCR al formulario); varias cierran el
  // formulario y abren la revisión en lista (ver importarListaForm.js).
  const permiteVarios = !edicion && typeof onEscanearVarios === "function";
  const inputArchivo = el("input", {
    type: "file",
    accept: "image/*",
    hidden: "true",
    ...(permiteVarios ? { multiple: "true" } : {}),
  });
  const btnCargarComprobante = el("button", { type: "button", class: "boton--secundario boton--secundario-icono" });
  // Antes de abrir el selector de archivos, se intenta leer una imagen del
  // portapapeles (útil cuando la persona ya copió una captura de pantalla o
  // una imagen desde otra app). Best-effort: si el navegador no soporta la
  // API, no hay permiso, o el portapapeles no tiene imagen, se cae al
  // selector de archivo normal sin mostrar ningún error — Safari y varios
  // WebViews de Android no soportan navigator.clipboard.read() para
  // imágenes, así que esto nunca puede ser el único camino.
  btnCargarComprobante.addEventListener("click", async () => {
    const archivoPortapapeles = await leerImagenPortapapeles();
    if (archivoPortapapeles && confirm("Detectamos una imagen copiada. ¿Usarla como comprobante?")) {
      await cargarComprobante(archivoPortapapeles);
      return;
    }
    inputArchivo.click();
  });
  const btnQuitarComprobante = el(
    "button",
    { type: "button", class: "boton--icono", "aria-label": "Quitar comprobante", hidden: "true" },
    [cerrarIcono()]
  );
  btnQuitarComprobante.addEventListener("click", () => {
    archivoComprobante = null;
    imagenEliminada = true;
    inputArchivo.value = "";
    pintarComprobante();
    actualizarBotones();
  });

  async function pintarComprobante() {
    limpiar(btnCargarComprobante);
    btnCargarComprobante.append(camaraIcono());
    if (archivoComprobante) {
      previewImg.src = URL.createObjectURL(archivoComprobante);
      previewImg.hidden = false;
      btnCargarComprobante.title = "Reemplazar comprobante";
      btnCargarComprobante.setAttribute("aria-label", "Reemplazar comprobante");
      btnQuitarComprobante.hidden = false;
    } else if (imagenExistente && !imagenEliminada) {
      btnCargarComprobante.title = "Reemplazar comprobante";
      btnCargarComprobante.setAttribute("aria-label", "Reemplazar comprobante");
      btnQuitarComprobante.hidden = false;
      try {
        previewImg.src = await urlComprobante(imagenExistente);
        previewImg.hidden = false;
      } catch {
        previewImg.hidden = true;
      }
    } else {
      previewImg.hidden = true;
      btnCargarComprobante.title = "Cargar comprobante";
      btnCargarComprobante.setAttribute("aria-label", "Cargar comprobante");
      btnQuitarComprobante.hidden = true;
    }
  }

  // Valores que puso el OCR la última vez. Sirve para distinguir "el usuario
  // no tocó el campo" (se puede reemplazar al cargar otro comprobante) de "lo
  // editó a mano" (se respeta). Se siembra con los valoresIniciales para que
  // un OCR previo también quede sujeto a reemplazo.
  let ultimoOcr = {
    comercio: inicial?.comercio ? String(inicial.comercio).trim() : "",
    monto: inicial?.monto ? formatoMontoCampo(inicial.monto) : "",
    fecha: inicial?.fecha ? isoAInputLocal(inicial.fecha.toISOString()) : "",
    detalle: inicial?.detalle ? String(inicial.detalle).trim() : "",
    // Categoría que esta misma sugerencia (por nombre de comercio) dejó
    // seleccionada, para no pisar una elección manual del usuario si llega
    // una respuesta tardía o se vuelve a cargar otro comprobante.
    categoriaId: null,
  };

  // Recuerda, por comercio, qué categoría usó la persona la última vez
  // (`categoria_por_comercio` en Supabase) y la preselecciona cuando el OCR
  // trae un nombre ya conocido. Solo pisa la categoría si sigue en blanco o
  // si todavía tiene el valor que puso esta misma sugerencia antes — si el
  // usuario ya eligió una categoría a mano, no se toca.
  let categoriaSugSecuencia = 0;
  async function sugerirCategoriaPorComercio(nombreComercio) {
    const token = ++categoriaSugSecuencia;
    let catId;
    try {
      catId = await categoriaPorComercio(tipoActual, modo, nombreComercio);
    } catch {
      return; // sin sugerencia: se completa a mano, como siempre
    }
    if (!catId || token !== categoriaSugSecuencia) return;
    if (categoriaId && categoriaId !== ultimoOcr.categoriaId) return;
    const existe = categorias.some(
      (c) => c.id === catId && c.tipo === tipoActual && c.modo === modo
    );
    if (!existe) return;
    categoriaId = catId;
    ultimoOcr.categoriaId = catId;
    pintarChips();
    actualizarSelectorCategoria();
    actualizarBotones();
  }

  function aplicarValoresOcr(resultado) {
    const comercioOcr = resultado.comercio ? String(resultado.comercio).trim() : "";
    const montoOcr = resultado.monto ? formatoMontoCampo(resultado.monto) : "";
    const fechaOcr = resultado.fecha ? isoAInputLocal(resultado.fecha.toISOString()) : "";
    const detalleOcr = resultado.detalle ? String(resultado.detalle).trim() : "";

    // Cada campo se reemplaza si está vacío o si todavía tiene el valor que
    // puso el OCR anterior; si el usuario lo editó a mano, no se toca.
    if (!nombre.value.trim() || nombre.value === ultimoOcr.comercio) {
      nombre.value = comercioOcr;
    }
    if (!parseCLP(monto.value) || monto.value === ultimoOcr.monto) {
      monto.value = montoOcr;
    }
    if (!fechaTocada || fecha.value === ultimoOcr.fecha) {
      // El campo vive dentro del panel "Más opciones", que en alta arranca
      // colapsado (grid-template-rows: 0fr + visibility: hidden). Abrir el
      // panel y asignar el valor en el mismo tick NO alcanza: el panel tarda
      // 0.28s en animar a visible (ver .mov-avanzado-contenido en app.css) y
      // varios navegadores móviles no repintan el <input type="datetime-
      // local"> si el valor se asigna mientras todavía está en esa
      // transición, dejando el campo en blanco aunque su valor interno sea
      // correcto. Por eso se reasigna al terminar la transición del panel
      // (o a los 300ms si no dispara, p.ej. con prefers-reduced-motion).
      if (fechaOcr) {
        setAvanzado(true);
        const reasignar = () => {
          fecha.value = fechaOcr;
        };
        avanzadoWrap.addEventListener("transitionend", reasignar, { once: true });
        setTimeout(reasignar, 300);
      }
      fecha.value = fechaOcr;
    }
    if (!detalle.value.trim() || detalle.value === ultimoOcr.detalle) {
      detalle.value = detalleOcr;
    }

    ultimoOcr = {
      comercio: comercioOcr,
      monto: montoOcr,
      fecha: fechaOcr,
      detalle: detalleOcr,
      categoriaId: null,
    };
    actualizarBotones();
    if (comercioOcr) sugerirCategoriaPorComercio(comercioOcr);
  }

  // Corre el pipeline de OCR sobre `file` y carga los resultados en el
  // formulario. Compartida por el selector de archivo (input type=file) y
  // por la imagen leída del portapapeles — mismo procesamiento para ambos
  // orígenes, no hay una segunda ruta de extracción.
  async function cargarComprobante(file) {
    archivoComprobante = file;
    imagenEliminada = false;
    await pintarComprobante();
    actualizarBotones();

    estadoOcr.textContent = "Leyendo comprobante…";
    debugOcr.hidden = true;
    // Overlay bloqueante: el OCR tarda varios segundos y el usuario no debe
    // tocar el formulario mientras corre.
    const quitarOverlay = mostrarOverlayCarga("Leyendo comprobante…");
    try {
      const { resultado, lineas, debugSecciones } = await leerComprobante(file);

      // eslint-disable-next-line no-console
      console.log("[OCR debug] resultado:", resultado, "líneas:", lineas.map((l) => l.text));
      aplicarValoresOcr(resultado);
      const faltantes = [];
      if (!resultado.monto) faltantes.push("el monto");
      if (!resultado.fecha) faltantes.push("la fecha");
      if (resultado.montoAusente && !resultado.monto && resultado.fecha) {
        estadoOcr.textContent = "No se detectó el monto. Completalo a mano.";
        debugOcrTexto.textContent = debugSecciones.join("\n\n");
        debugOcr.hidden = false;
        monto.focus();
      } else if (faltantes.length === 0 && resultado.montoDudoso) {
        estadoOcr.textContent = "Revisá el monto: no se pudo leer con seguridad.";
        debugOcrTexto.textContent = debugSecciones.join("\n\n");
        debugOcr.hidden = false;
      } else if (faltantes.length === 0) {
        estadoOcr.textContent = "";
      } else {
        estadoOcr.textContent = `No se detectó ${faltantes.join(" ni ")}. Completalo a mano.`;
        debugOcrTexto.textContent = debugSecciones.join("\n\n");
        debugOcr.hidden = false;
      }
    } catch {
      estadoOcr.textContent = "No se pudo leer el comprobante. Completá los datos a mano.";
    } finally {
      quitarOverlay();
    }
  }

  inputArchivo.addEventListener("change", () => {
    const archivos = [...inputArchivo.files];
    if (archivos.length > 1 && permiteVarios) {
      inputArchivo.value = "";
      cerrar();
      onEscanearVarios(archivos, tipoActual);
      return;
    }
    if (archivos[0]) cargarComprobante(archivos[0]);
  });

  const comprobante = el("div", { class: "comprobante-campo comprobante-campo--secundario" }, [
    el("div", { class: "comprobante-caja" }, [previewImg, btnQuitarComprobante, inputArchivo]),
    estadoOcr,
    debugOcr,
  ]);

  const activo = el("input", { id: "mov-activo", type: "checkbox" });
  activo.checked = movimiento ? movimiento.activo !== false : true;

  const pagado = el("input", { id: "mov-pagado", type: "checkbox" });
  pagado.checked = Boolean(movimiento?.pagado);
  const recurrente = el("input", { id: "mov-recurrente", type: "checkbox" });
  recurrente.checked = Boolean(movimiento?.recurrente);
  const frecuencia = el(
    "select",
    { id: "mov-frecuencia" },
    FRECUENCIAS.map(([v, t]) => el("option", { value: v, text: t }))
  );
  frecuencia.value = movimiento?.frecuencia || "mensual";
  frecuencia.disabled = !recurrente.checked;
  recurrente.addEventListener("change", () => {
    frecuencia.disabled = !recurrente.checked;
    actualizarBotones();
  });

  const chips = el("div", { class: "mov-chips" });
  let usoPorCategoria = {};
  // El orden de las tarjetas rápidas depende de `usoCategorias` (RPC async).
  // `usoListo` evita el primer render con orden provisional: hasta que el uso
  // llega (o vence la espera) se muestra un placeholder y luego se pinta una
  // sola vez con el orden definitivo. `usoSecuencia` descarta respuestas
  // obsoletas si se cambia de tipo mientras una carga está en vuelo.
  let usoListo = false;
  let usoSecuencia = 0;

  function categoriasDelTipo() {
    return categorias
      .filter((c) => c.tipo === tipoActual && c.modo === modo)
      .sort(
        (a, b) =>
          (usoPorCategoria[b.id] || 0) - (usoPorCategoria[a.id] || 0) ||
          a.orden - b.orden ||
          a.nombre.localeCompare(b.nombre)
      );
  }

  function chip(c) {
    const color = c.color || (tipoActual === "ingreso" ? "#1b7f4d" : "#c0392b");
    const icono = el("span", { class: "mov-chip-icono" }, [nodoIconoCategoria(c)]);
    // Mismo tratamiento visual que la lista de Movimientos (.fila-icono):
    // fondo pastel (tinte suave del color de la categoría) e ícono en el
    // color pleno, en lugar de círculo sólido con ícono blanco.
    icono.style.background = `color-mix(in srgb, ${color} 16%, transparent)`;
    icono.style.color = color;
    const b = el("button", { type: "button", class: "mov-chip" }, [
      icono,
      el("span", { class: "mov-chip-texto", text: c.nombre }),
    ]);
    b.dataset.id = c.id;
    if (c.color) b.style.setProperty("--chip-color", c.color);
    b.addEventListener("click", () => {
      categoriaId = c.id;
      marcarChipActivo();
      actualizarSelectorCategoria();
      actualizarBotones();
    });
    return b;
  }

  // --- Selector grande de categoría (arriba del todo) ---
  const catSelectorIcono = el("span", { class: "mov-cat-selector-icono" });
  const catSelectorNombre = el("span", { class: "mov-cat-selector-nombre" });
  const catSelector = el(
    "button",
    { type: "button", class: "mov-cat-selector" },
    [
      catSelectorIcono,
      el("div", { class: "mov-cat-selector-texto" }, [
        el("span", { class: "mov-cat-selector-etiqueta", text: "Seleccionar categoría" }),
        catSelectorNombre,
      ]),
      chevronAbajo(),
    ]
  );
  catSelector.addEventListener("click", () => abrirListaCompleta(categoriasDelTipo()));
  function actualizarSelectorCategoria() {
    const cat = categorias.find((c) => c.id === categoriaId) || null;
    limpiar(catSelectorIcono);
    catSelectorIcono.append(nodoIconoCategoria(cat));
    catSelectorNombre.textContent = cat ? cat.nombre : "Categoría";
  }

  function marcarChipActivo() {
    for (const b of chips.children) {
      if (b.dataset.id) b.classList.toggle("activo", b.dataset.id === categoriaId);
    }
  }

  // Tarjeta neutra (misma silueta que un chip de categoría) para las dos
  // acciones de la fila: abrir la lista completa y crear una categoría.
  function chipAccion(clase, fabricaIcono, contenidoTexto, onClick) {
    return el("button", { type: "button", class: `mov-chip ${clase}`, onClick }, [
      el("span", { class: "mov-chip-icono mov-chip-icono--neutro" }, [fabricaIcono()]),
      el("span", { class: "mov-chip-texto" }, contenidoTexto),
    ]);
  }

  function pintarChips() {
    limpiar(chips);
    const lista = categoriasDelTipo();

    // En mobile 4 categorías + "Nueva categoría" (5 tarjetas de 96px) no
    // entran en el ancho de pantalla sin hacer scroll horizontal, y "Nueva
    // categoría" quedaba invisible de entrada. Con una menos, las 4 tarjetas
    // totales (3 + Nueva) sí entran. Mismo breakpoint que el resto de la app
    // usa para mobile (sidebar/drawer, ver app.css).
    const maxCategorias = window.matchMedia("(max-width: 720px)").matches ? 3 : 4;

    // Mientras no llega el uso, placeholder del mismo tamaño (evita el
    // reordenamiento visible cuando la RPC responde).
    if (!usoListo) {
      for (let i = 0; i < Math.min(maxCategorias, lista.length); i++) {
        chips.append(el("span", { class: "mov-chip mov-chip--esqueleto", "aria-hidden": "true" }));
      }
      chips.append(
        chipAccion("mov-chip--nueva-tile", mas, ["Nueva categoría"], abrirNuevaCategoria)
      );
      return;
    }

    for (const c of lista.slice(0, maxCategorias)) chips.append(chip(c));
    if (categoriaId && !lista.slice(0, maxCategorias).some((c) => c.id === categoriaId)) {
      const sel = lista.find((c) => c.id === categoriaId);
      // La categoría seleccionada que no está entre las primeras se muestra
      // igualmente, al principio de la fila.
      if (sel) chips.insertBefore(chip(sel), chips.children[0] || null);
    }
    chips.append(
      chipAccion("mov-chip--nueva-tile", mas, ["Nueva categoría"], abrirNuevaCategoria)
    );
    marcarChipActivo();
  }

  function abrirNuevaCategoria() {
    abrirCategoriaForm({
      modoInicial: modo,
      tipoInicial: tipoActual,
      onGuardado: (nueva) => {
        categorias.push(nueva);
        categoriaId = nueva.id;
        pintarChips();
        actualizarSelectorCategoria();
        actualizarBotones();
      },
    });
  }

  function abrirListaCompleta(lista) {
    // Selección en dos pasos: al tocar una tarjeta se resalta; recién
    // "Seleccionar" la aplica y cierra. "Cancelar" / X cierran sin cambios.
    let seleccionadaId = categoriaId;

    const buscador = el("input", {
      type: "search",
      placeholder: "Buscar categorías…",
      "aria-label": "Buscar categorías",
    });
    const grid = el("div", { class: "cat-picker-grid" });

    const btnSeleccionar = el("button", {
      type: "button",
      class: "boton--primario",
      text: "Seleccionar",
      onClick: () => {
        if (!seleccionadaId) return;
        categoriaId = seleccionadaId;
        cerrarLista();
        pintarChips();
        actualizarSelectorCategoria();
        actualizarBotones();
      },
    });
    const btnCancelar = el("button", {
      type: "button",
      text: "Cancelar",
      onClick: () => cerrarLista(),
    });

    function sincronizarSeleccion() {
      for (const tile of grid.children) {
        if (tile.dataset.id) tile.classList.toggle("activo", tile.dataset.id === seleccionadaId);
      }
      btnSeleccionar.disabled = !seleccionadaId;
    }

    function pintarGrid() {
      limpiar(grid);
      const q = buscador.value.trim().toLowerCase();
      const filtradas = q ? lista.filter((c) => c.nombre.toLowerCase().includes(q)) : lista;
      for (const c of filtradas) {
        const color = c.color || (tipoActual === "ingreso" ? "#1b7f4d" : "#c0392b");
        const icono = el("span", { class: "mov-chip-icono" }, [nodoIconoCategoria(c)]);
        icono.style.background = `color-mix(in srgb, ${color} 16%, transparent)`;
        icono.style.color = color;
        const tile = el("button", { type: "button", class: "mov-chip" }, [
          icono,
          el("span", { class: "mov-chip-texto", text: c.nombre }),
        ]);
        tile.dataset.id = c.id;
        tile.addEventListener("click", () => {
          seleccionadaId = c.id;
          sincronizarSeleccion();
        });
        grid.append(tile);
      }
      if (!q) {
        grid.append(
          chipAccion("mov-chip--nueva-tile", mas, ["Nueva categoría"], () => {
            cerrarLista();
            abrirNuevaCategoria();
          })
        );
      } else if (!filtradas.length) {
        grid.append(el("p", { class: "cat-picker-vacio", text: "Sin resultados." }));
      }
      sincronizarSeleccion();
    }

    buscador.addEventListener("input", pintarGrid);
    pintarGrid();

    const cont = el("div", { class: "mov-rapido-campo cat-picker" }, [
      el("div", { class: "cat-picker-buscar" }, [lupaIcono(), buscador]),
      grid,
    ]);
    const { cerrar: cerrarLista } = montarModal({
      titulo: "Elegir categoría",
      subtitulo: "Selecciona la categoría que mejor se ajuste a este movimiento.",
      icono: etiquetaIcono,
      contenido: cont,
      acciones: [btnCancelar, btnSeleccionar],
      claseExtra: "modal-panel--ancho",
    });
  }

  // Autocompletado de comercio (debounce simple).
  let debounce;
  nombre.addEventListener("input", () => {
    actualizarBotones();
    clearTimeout(debounce);
    const q = nombre.value.trim();
    if (q.length < 2) return;
    debounce = setTimeout(async () => {
      try {
        const res = await sugerenciasComercio(tipoActual, modo, q);
        limpiar(sugerencias);
        for (const s of res) sugerencias.append(el("option", { value: s.nombre }));
      } catch {
        /* sin sugerencias */
      }
    }, 250);
  });

  // Vive en la cabecera del modal (fuera del <form> en el DOM), asociado
  // por el atributo form= — así el clic sigue disparando el mismo submit
  // de siempre aunque el botón ya no esté anidado adentro. Sin botón
  // Cancelar: la "X" de la cabecera ya cierra el modal.
  const textoGuardar = el("span", { text: "Guardar" });
  const btnGuardar = el(
    "button",
    { type: "submit", form: "form-movimiento", class: "boton--primario mov-guardar" },
    [check(), textoGuardar]
  );

  function formValido() {
    return Boolean(nombre.value.trim()) && parseCLP(monto.value) > 0 && Boolean(categoriaId);
  }
  function huboCambios() {
    if (!edicion) return true;
    return (
      nombre.value.trim() !== movimiento.nombre ||
      parseCLP(monto.value) !== Math.round(movimiento.monto) ||
      tipoActual !== movimiento.tipo ||
      categoriaId !== (movimiento.categoria_id || null) ||
      (tipoActual === "gasto" && personaId !== (movimiento.persona_id || null)) ||
      new Date(fecha.value).toISOString() !== new Date(movimiento.fecha).toISOString() ||
      (detalle.value.trim() || null) !== (movimiento.detalle || null) ||
      activo.checked !== (movimiento.activo !== false) ||
      (esEstimado && pagado.checked !== Boolean(movimiento.pagado)) ||
      (esEstimado && recurrente.checked !== Boolean(movimiento.recurrente)) ||
      (esEstimado &&
        recurrente.checked &&
        frecuencia.value !== (movimiento.frecuencia || "mensual")) ||
      archivoComprobante !== null ||
      imagenEliminada
    );
  }
  function actualizarBotones() {
    btnGuardar.disabled = !(formValido() && huboCambios());
    // El botón dice qué se guarda y por cuánto: "Guardar gasto · $15.000".
    const n = parseCLP(monto.value);
    const base = edicion ? "Guardar cambios" : tipoActual === "ingreso" ? "Guardar ingreso" : "Guardar gasto";
    textoGuardar.textContent = n > 0 ? `${base} · ${formatoCLP(n)}` : base;
    if (typeof sincronizarFechaChips === "function") sincronizarFechaChips();
    emitirVistaPrevia();
  }
  // Vista previa en la pantalla que abrió el formulario: avisa el movimiento
  // que se está escribiendo. Al cerrar sin guardar se avisa null para volver
  // a los valores reales.
  function emitirVistaPrevia() {
    if (!onVistaPrevia) return;
    const n = parseCLP(monto.value);
    // La fecha original se respeta si no se tocó: el campo no guarda segundos.
    const mismaFecha = edicion && fecha.value === isoAInputLocal(movimiento.fecha);
    onVistaPrevia({
      ...(edicion ? { id: movimiento.id } : {}),
      tipo: tipoActual,
      monto: n > 0 ? n : 0,
      activo: activo.checked,
      pagado: esEstimado && pagado.checked,
      categoria_id: categoriaId,
      categoria: categorias.find((c) => c.id === categoriaId) || null,
      ...(mismaFecha
        ? { fecha: movimiento.fecha, fecha_local: movimiento.fecha_local }
        : {
            fecha: fecha.value ? new Date(fecha.value).toISOString() : "",
            fecha_local: fecha.value.slice(0, 10),
          }),
    });
  }

  function campo(etiqueta, input) {
    return el("label", { class: "campo", for: input.id, text: etiqueta }, [input]);
  }

  // Encabezado de sección del formulario: icono de acento + título en
  // negrita y, opcionalmente, una acción alineada a la derecha.
  function seccionCab(fabricaIcono, texto, accion = null) {
    return el("div", { class: "mov-seccion-cab" }, [
      el("span", { class: "mov-seccion-titulo" }, [
        el("span", { class: "mov-seccion-icono" }, [fabricaIcono()]),
        texto,
      ]),
      accion,
    ]);
  }

  // Campo con encabezado de icono + título (mismo estilo que las secciones
  // principales), usado dentro del panel "Más opciones".
  //
  // El <input> queda como hermano del <label>, NO anidado: un <label for>
  // que además envuelve a su control hace que el navegador dispare un
  // segundo click sintético sobre el input, y ese segundo click cierra de
  // inmediato el selector nativo de <input type="datetime-local"> (parecía
  // que no abría). Con el input afuera, un solo click llega al control.
  function campoConCab(fabricaIcono, etiqueta, input) {
    return el("div", { class: "campo mov-avanzado-campo" }, [
      el("label", { class: "mov-seccion-cab", for: input.id }, [
        el("span", { class: "mov-seccion-titulo" }, [
          el("span", { class: "mov-seccion-icono" }, [fabricaIcono()]),
          etiqueta,
        ]),
      ]),
      input,
    ]);
  }

  // Opción tipo switch: interruptor a la izquierda + nombre y, si aplica,
  // una línea de ayuda debajo.
  function opcionCheck(input, etiqueta, ayuda = null) {
    return el("label", { class: "campo campo--check mov-opcion-switch", for: input.id }, [
      input,
      el("span", { class: "mov-opcion-switch-texto" }, [
        el("span", { class: "mov-opcion-switch-nombre", text: etiqueta }),
        ...(ayuda ? [el("span", { class: "mov-opcion-switch-ayuda", text: ayuda })] : []),
      ]),
    ]);
  }

  const checksOpciones = [
    opcionCheck(activo, "Activo", "El movimiento se incluirá en tus reportes."),
  ];
  if (esEstimado) {
    checksOpciones.push(
      opcionCheck(pagado, "Pagado", "Marcá el estimado como ya concretado."),
      opcionCheck(recurrente, "Recurrente", "Se repetirá según la frecuencia elegida.")
    );
  }
  const seccionOpciones = el("div", { class: "mov-opciones" }, [
    ...checksOpciones,
    ...(esEstimado ? [campo("Frecuencia", frecuencia)] : []),
  ]);

  // --- Persona (solo gastos). `personas` queda en null mientras carga, si
  // falla o si la tabla no existe: la sección no se muestra y el guardado no
  // toca la persona. ---
  let personas = null;
  const chipsPersona = el("div", {
    class: "mov-fecha-chips",
    role: "group",
    "aria-label": "¿De quién es el gasto?",
  });
  const campoPersona = el("div", { class: "campo mov-persona" }, [
    seccionCab(usuariosIcono, "¿De quién es el gasto?"),
    chipsPersona,
  ]);
  function chipPersona(id, nombrePersona, color) {
    return el(
      "button",
      {
        type: "button",
        class: "mov-fecha-chip mov-persona-chip" + (personaId === id ? " activo" : ""),
        "aria-pressed": String(personaId === id),
        onClick: () => {
          personaId = id;
          sincronizarPersona();
          actualizarBotones();
        },
      },
      [puntoPersona(color), el("span", { text: nombrePersona })]
    );
  }
  function sincronizarPersona() {
    campoPersona.style.display = personas && tipoActual === "gasto" ? "" : "none";
    if (!personas) return;
    limpiar(chipsPersona);
    chipsPersona.append(
      chipPersona(null, NOMBRE_YO, COLOR_YO),
      // Una archivada solo aparece si el gasto que se edita ya es suyo.
      ...personas
        .filter((p) => !p.archivada || p.id === movimiento?.persona_id)
        .map((p) => chipPersona(p.id, p.nombre, p.color)),
      el(
        "button",
        {
          type: "button",
          class: "mov-fecha-chip mov-persona-chip mov-persona-chip--nueva",
          onClick: () =>
            abrirPersonaForm({
              personas,
              onGuardado: (nueva) => {
                personas.push(nueva);
                personaId = nueva.id;
                sincronizarPersona();
                actualizarBotones();
              },
            }),
        },
        [mas(), el("span", { text: "Persona" })]
      )
    );
  }
  sincronizarPersona();
  listarPersonas()
    .then((lista) => {
      personas = lista;
      sincronizarPersona();
    })
    .catch(() => {
      /* sin la lista no se ofrece el campo; el gasto se guarda igual */
    });

  // --- "Más opciones": secciona los campos secundarios en un panel
  // colapsable. Solo cambia la presentación: los inputs siguen montados y
  // conservan su valor esté abierto o cerrado, así el submit no cambia. ---
  const avanzadoInner = el("div", { class: "mov-avanzado-inner" }, [
    el("div", { class: "mov-avanzado-panel" }, [
      campoConCab(notaIcono, "Detalle (opcional)", detalle),
      campoConCab(calendarioIcono, "Fecha y hora", fecha),
      seccionOpciones,
    ]),
  ]);
  const btnAvanzado = el(
    "button",
    {
      type: "button",
      class: "mov-avanzado-toggle",
      "aria-expanded": "false",
      "aria-controls": "mov-avanzado-contenido",
    },
    [el("span", { text: "Más opciones" }), el("span", { class: "mov-avanzado-chevron" }, [chevronAbajo()])]
  );
  const avanzadoWrap = el("div", { class: "mov-avanzado" }, [
    btnAvanzado,
    el("div", { class: "mov-avanzado-contenido", id: "mov-avanzado-contenido" }, [avanzadoInner]),
  ]);
  function setAvanzado(abierto) {
    btnAvanzado.setAttribute("aria-expanded", String(abierto));
    avanzadoWrap.classList.toggle("mov-avanzado--abierto", abierto);
  }
  btnAvanzado.addEventListener("click", () => {
    setAvanzado(btnAvanzado.getAttribute("aria-expanded") !== "true");
  });
  // Al editar, abrir de entrada si hay algo que el usuario debería ver: un
  // detalle escrito o una opción fuera de su valor por defecto (Activo
  // desmarcado, o Pagado/Recurrente marcados en modo estimado). La fecha
  // no cuenta: en edición siempre trae la del movimiento y forzaría el
  // panel abierto en todos los casos. En alta siempre empieza cerrado.
  const opcionesFueraDeDefault =
    !activo.checked || (esEstimado && (pagado.checked || recurrente.checked));
  setAvanzado(edicion && (Boolean(detalle.value.trim()) || opcionesFueraDeDefault));

  // --- Accesos rápidos (solo en alta): escanear un comprobante (el mismo
  // botón de cámara de Comercio) o importar varios desde capturas. ---
  function accesoRapido(clase, fabricaIcono, titulo, sub, onClick) {
    return el("button", { type: "button", class: `mov-acceso ${clase}`, onClick }, [
      el("span", { class: "mov-acceso-icono" }, [fabricaIcono()]),
      el("span", { class: "mov-acceso-texto" }, [
        el("span", { class: "mov-acceso-titulo", text: titulo }),
        el("span", { class: "mov-acceso-sub", text: sub }),
      ]),
    ]);
  }
  const accesos = edicion
    ? null
    : el("div", { class: "mov-accesos" }, [
        el("div", { class: "mov-accesos-fila" }, [
          accesoRapido("mov-acceso--escanear", camaraIcono, "Escanear comprobante", permiteVarios ? "Uno o varios" : "Completa el formulario", () =>
            btnCargarComprobante.click()
          ),
          typeof onImportar === "function"
            ? accesoRapido("mov-acceso--importar", listaIcono, "Importar varios", "Capturas de tu banco", () => {
                cerrar();
                onImportar(tipoActual);
              })
            : null,
        ]),
        el("p", { class: "mov-accesos-separador" }, [el("span", { text: "o ingrésalo a mano" })]),
      ]);

  // --- Atajos de fecha (solo en alta): Hoy / Ayer / Otra fecha. Escriben
  // en el mismo campo "Fecha y hora" de Más opciones. ---
  function mismoDia(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }
  function fijarDia(desplazamiento) {
    const actual = fecha.value ? new Date(fecha.value) : new Date();
    const hoy = new Date();
    const d = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - desplazamiento);
    d.setHours(actual.getHours(), actual.getMinutes());
    fecha.value = isoAInputLocal(d.toISOString());
    fechaTocada = true;
    actualizarBotones();
  }
  const chipHoy = el("button", { type: "button", class: "mov-fecha-chip", text: "Hoy", onClick: () => fijarDia(0) });
  const chipAyer = el("button", { type: "button", class: "mov-fecha-chip", text: "Ayer", onClick: () => fijarDia(1) });
  const chipOtra = el("button", {
    type: "button",
    class: "mov-fecha-chip",
    text: "Otra fecha",
    onClick: () => {
      setAvanzado(true);
      setTimeout(() => {
        fecha.focus();
        try {
          fecha.showPicker?.();
        } catch {
          /* algunos navegadores no permiten abrirlo sin gesto directo */
        }
      }, 300);
    },
  });
  function sincronizarFechaChips() {
    const v = fecha.value ? new Date(fecha.value) : null;
    const hoy = new Date();
    const ayer = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 1);
    const esHoy = Boolean(v) && mismoDia(v, hoy);
    const esAyer = Boolean(v) && mismoDia(v, ayer);
    chipHoy.classList.toggle("activo", esHoy);
    chipAyer.classList.toggle("activo", esAyer);
    chipOtra.classList.toggle("activo", Boolean(v) && !esHoy && !esAyer);
    chipOtra.textContent =
      v && !esHoy && !esAyer
        ? v.toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric" })
        : "Otra fecha";
  }
  fecha.addEventListener("input", sincronizarFechaChips);
  const fechaRapida = edicion
    ? null
    : el("div", { class: "campo mov-fecha-rapida" }, [
        seccionCab(calendarioIcono, esEstimado ? "Fecha de vencimiento" : "Fecha"),
        el("div", { class: "mov-fecha-chips", role: "group", "aria-label": "Fecha" }, [chipHoy, chipAyer, chipOtra]),
      ]);

  // Orden pensado para registrar rápido: tipo → monto → comercio →
  // categoría → persona → fecha, y lo secundario en "Más opciones".
  const filas = [
    accesos,
    selectorTipoMov,
    el("div", { class: "campo campo-monto" }, [
      seccionCab(dolarCirculoIcono, "Monto"),
      el("div", { class: "input-monto input-monto--grande" }, [
        el("span", { class: "input-monto-simbolo", text: "$" }),
        monto,
      ]),
    ]),
    el("div", { class: "campo" }, [
      seccionCab(tiendaIcono, "Comercio"),
      el("div", { class: "comercio-fila" }, [
        el("div", { class: "comercio-input" }, [lupaIcono(), nombre]),
        // En alta ya está el acceso "Escanear comprobante" arriba (que dispara
        // este mismo botón aunque no esté montado); en edición no hay accesos,
        // así que el botón queda como única forma de reemplazar el comprobante.
        edicion ? btnCargarComprobante : null,
      ]),
    ]),
    sugerencias,
    comprobante,
    catSelector,
    el("div", { class: "campo mov-rapido-campo" }, [
      seccionCab(
        etiquetaIcono,
        "Categoría",
        el(
          "button",
          {
            type: "button",
            class: "mov-ver-todas",
            onClick: () => abrirListaCompleta(categoriasDelTipo()),
          },
          [el("span", { text: "Ver todas" }), flechaDer()]
        )
      ),
      chips,
    ]),
    campoPersona,
    fechaRapida,
    avanzadoWrap,
  ];

  const form = el(
    "form",
    {
      id: "form-movimiento",
      class: "form-mov",
      onSubmit: async (ev) => {
        ev.preventDefault();
        error.textContent = "";
        if (!formValido()) {
          error.textContent = "Completá nombre, monto mayor a 0 y categoría.";
          return;
        }
        btnGuardar.disabled = true;
        const datos = {
          nombre: nombre.value.trim(),
          monto: parseCLP(monto.value),
          tipo: tipoActual,
          modo,
          categoria_id: categoriaId,
          fecha: new Date(fecha.value).toISOString(),
          detalle: detalle.value.trim() || null,
          activo: activo.checked,
          pagado: esEstimado ? pagado.checked : false,
          recurrente: esEstimado ? recurrente.checked : false,
          frecuencia: esEstimado && recurrente.checked ? frecuencia.value : null,
          ...(personas ? { persona_id: tipoActual === "gasto" ? personaId : null } : {}),
        };
        try {
          if (archivoComprobante) {
            const sesion = await sesionActual();
            datos.imagen = await subirComprobante(sesion.user.id, archivoComprobante);
          } else if (imagenEliminada) {
            datos.imagen = null;
          }

          // Solo tiene sentido en alta: si se está editando, el movimiento
          // ya es "el mismo", no un duplicado nuevo.
          const duplicado = edicion
            ? null
            : await buscarMovimientoDuplicado({
                modo,
                nombre: datos.nombre,
                monto: datos.monto,
                fecha: datos.fecha,
              });

          if (duplicado) {
            const accion = await confirmarDuplicado(duplicado);
            if (accion === "cancelar") {
              btnGuardar.disabled = false;
              return;
            }
            if (accion === "reemplazar") {
              await actualizarMovimiento(duplicado.id, datos);
              if (duplicado.imagen && duplicado.imagen !== datos.imagen) {
                eliminarComprobante(duplicado.imagen); // best-effort, no bloquea el guardado
              }
            } else {
              await crearMovimiento(datos);
            }
          } else if (edicion) {
            await actualizarMovimiento(movimiento.id, datos);
          } else {
            await crearMovimiento(datos);
          }

          if (imagenExistente && (archivoComprobante || imagenEliminada)) {
            eliminarComprobante(imagenExistente); // best-effort, no bloquea el guardado
          }

          guardado = true;
          cerrar();
          onGuardado?.();
        } catch (e) {
          error.textContent = "No se pudo guardar. Intentá de nuevo.";
          btnGuardar.disabled = false;
        }
      },
    },
    [el("div", { class: "form-mov-secciones" }, filas), error]
  );

  // true tras guardar: la pantalla recarga sus datos y no hace falta revertir
  // la vista previa (evita un parpadeo con los totales anteriores).
  let guardado = false;
  const btnCancelarForm = el("button", { type: "button", class: "mov-cancelar", text: "Cancelar", onClick: () => cerrar() });
  // Panel lateral en escritorio y pantalla completa en móvil (ver CSS
  // .modal-panel--mov); Guardar queda fijo en el pie.
  const { cerrar } = montarModal({
    titulo: edicion ? "Editar movimiento" : "Nuevo movimiento",
    subtitulo: `${edicion ? "Modifica los datos de este movimiento" : "Se registra en"} ${
      edicion ? "" : esEstimado ? "Estimado" : "Real"
    }`.trim(),
    icono: edicion ? lapiz : mas,
    contenido: form,
    acciones: [btnCancelarForm, btnGuardar],
    claseExtra: "modal-panel--lateral modal-panel--mov",
    claseOverlay: "modal-overlay--lateral",
    // Cancelar, X, Escape o clic fuera: la pantalla vuelve a los valores reales.
    onCerrar: () => {
      if (!guardado) onVistaPrevia?.(null);
    },
  });

  fecha.addEventListener("input", emitirVistaPrevia);
  activo.addEventListener("change", emitirVistaPrevia);
  pagado.addEventListener("change", emitirVistaPrevia);

  function cargarUso() {
    const token = ++usoSecuencia;
    usoListo = false;
    usoPorCategoria = {};
    pintarChips(); // placeholder mientras carga

    const marcarListo = () => {
      if (token !== usoSecuencia || usoListo) return;
      usoListo = true;
      pintarChips();
    };
    // Reserva: si la RPC tarda demasiado o falla, no dejar el placeholder fijo.
    const reserva = setTimeout(marcarListo, 1500);

    usoCategorias(tipoActual, modo)
      .then((rows) => {
        if (token === usoSecuencia) {
          usoPorCategoria = Object.fromEntries(rows.map((r) => [r.categoria_id, Number(r.n)]));
        }
      })
      .catch(() => {
        /* sin datos de uso: se ordena por orden y nombre */
      })
      .then(() => {
        if (token !== usoSecuencia) return;
        clearTimeout(reserva);
        marcarListo();
      });
  }

  cargarUso();
  actualizarSelectorCategoria();
  pintarComprobante();
  actualizarBotones();
}
