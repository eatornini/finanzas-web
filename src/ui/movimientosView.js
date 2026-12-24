import { el, limpiar } from "./dom.js";
import { listarMovimientos, actualizarMovimiento, eliminarMovimiento } from "../data/movimientos.js";
import { listarCategorias } from "../data/categorias.js";
import {
  basura,
  lupaIcono,
  embudoIcono,
  chevronAbajo,
  check,
  mas,
  cerrarIcono,
  intercambioIcono,
  calendarioIcono,
  listaIcono,
} from "./iconos.js";
import { listarPersonas } from "../data/personas.js";
import { clavePersona, YO, NOMBRE_YO } from "../logic/personas.js";
import { puntoPersona } from "./personasSeccion.js";
import { colorMovimiento } from "./iconosCategoria.js";
import { nodoIconoCategoria } from "./iconoCategoria.js";
import { montarPanelResumen, montarKpis } from "./panelResumenView.js";
import { abrirMovimientoForm } from "./movimientoForm.js";
import { importarListaMovimientos, importarComprobantes } from "./importarListaForm.js";
import { filtrarParaCalculos, calcularTotales } from "../logic/totales.js";
import { agruparPorFecha, agruparPorCategoria } from "../logic/agrupacionMovimientos.js";
import { etiquetaDia, etiquetaPeriodo } from "../logic/periodos.js";
import { formatoCLP } from "../logic/dinero.js";
import { nombreVisible, etiquetaRelativaDia } from "../logic/presentacion.js";
import { prefs } from "../prefs.js";
import { tituloVista } from "./tituloVista.js";

export async function montarMovimientos(
  contenedor,
  { rango, modo, tipo, fechaRef, categoriaInicial = null, irA }
) {
  limpiar(contenedor);

  const error = el("p", { class: "error", role: "alert" });
  const badge = el("span", { class: "badge", text: "0" });
  const subtitulo = el("p", {});
  const buscador = el("input", {
    class: "buscador",
    type: "search",
    placeholder: "Buscar",
    "aria-label": "Buscar movimientos",
  });
  const btnFiltros = el(
    "button",
    { class: "boton--filtros", "aria-label": "Filtros" },
    [embudoIcono()]
  );
  const panelFiltros = el("div", {
    class: "panel-filtros",
    role: "dialog",
    "aria-label": "Filtros",
    hidden: "true",
  });
  // Fondo oscuro para el modo bottom sheet en móvil (en escritorio queda
  // oculto por CSS y el panel sigue siendo un popover anclado al botón).
  const backdropFiltros = el("div", { class: "panel-filtros-backdrop", hidden: "true" });
  const selCategoria = el("select", {}, [el("option", { value: "", text: "Todas las categorías" })]);
  const ORDENES = [
    ["fecha_desc", "Más recientes primero"],
    ["fecha_asc", "Más antiguos primero"],
    ["monto_desc", "Monto: mayor a menor"],
    ["monto_asc", "Monto: menor a mayor"],
  ];
  const selOrden = el(
    "select",
    {},
    ORDENES.map(([v, t]) => el("option", { value: v, text: t }))
  );
  const selectDe = (opciones) =>
    el(
      "select",
      {},
      opciones.map(([v, t]) => el("option", { value: v, text: t }))
    );
  // "Estado" (activo/inactivo) aplica a ambos modos; "Pago" (pagado/pendiente)
  // solo tiene sentido en estimado, donde los movimientos se marcan pagados.
  const selEstado = selectDe([
    ["", "Todos"],
    ["activo", "Solo activos"],
    ["inactivo", "Solo inactivos"],
  ]);
  const selPago = selectDe([
    ["", "Todos"],
    ["pagado", "Solo pagados"],
    ["pendiente", "Solo pendientes"],
  ]);
  // Persona a la que corresponde el gasto. Solo se muestra si hay alguna
  // además de "Yo" (ver actualizarOpcionesPersona).
  const selPersona = selectDe([["", "Todas"]]);
  const campoPersona = el("label", { text: "Persona" }, [selPersona]);
  campoPersona.style.display = "none";
  const btnCerrarFiltros = el(
    "button",
    { class: "boton--icono panel-filtros-cerrar", type: "button", "aria-label": "Cerrar filtros" },
    [cerrarIcono()]
  );
  panelFiltros.append(
    ...[
      el("div", { class: "panel-filtros-cabecera" }, [
        el("span", { class: "panel-filtros-titulo", text: "Filtros" }),
        btnCerrarFiltros,
      ]),
      el("label", { text: "Categoría" }, [selCategoria]),
      campoPersona,
      el("label", { text: "Ordenar por" }, [selOrden]),
      el("label", { text: "Estado" }, [selEstado]),
      modo === "estimado" ? el("label", { text: "Pago" }, [selPago]) : null,
    ].filter(Boolean)
  );

  function alTeclearFiltros(ev) {
    if (ev.key === "Escape") cerrarFiltros();
  }
  // En escritorio el panel es un popover sin backdrop que cubra la
  // pantalla (eso es solo el bottom sheet móvil) — por eso hace falta este
  // listener aparte para cerrar al hacer clic fuera del panel/botón.
  function alClickFuera(ev) {
    if (panelFiltros.contains(ev.target) || btnFiltros.contains(ev.target)) return;
    cerrarFiltros();
  }
  function abrirFiltros() {
    if (!panelFiltros.hidden) return;
    panelFiltros.hidden = false;
    backdropFiltros.hidden = false;
    btnFiltros.classList.add("activo");
    document.addEventListener("keydown", alTeclearFiltros);
    document.addEventListener("click", alClickFuera, true);
  }
  function cerrarFiltros() {
    if (panelFiltros.hidden) return;
    panelFiltros.hidden = true;
    backdropFiltros.hidden = true;
    btnFiltros.classList.remove("activo");
    document.removeEventListener("keydown", alTeclearFiltros);
    document.removeEventListener("click", alClickFuera, true);
  }
  btnFiltros.addEventListener("click", () => {
    if (panelFiltros.hidden) abrirFiltros();
    else cerrarFiltros();
  });
  btnCerrarFiltros.addEventListener("click", cerrarFiltros);
  backdropFiltros.addEventListener("click", cerrarFiltros);

  // Punto indicador en el botón de filtros: refleja si hay algún filtro
  // aplicado (categoría, persona, estado o pago). "Ordenar por" no cuenta como
  // filtro, así que selOrden queda afuera a propósito.
  function actualizarIndicadorFiltros() {
    const hayFiltro = Boolean(
      selCategoria.value || selPersona.value || selEstado.value || selPago.value
    );
    btnFiltros.classList.toggle("boton--filtros--marcado", hayFiltro);
  }

  const opcionesVista =
    modo === "estimado"
      ? [
          { valor: "gasto", texto: "Gastos" },
          { valor: "ingreso", texto: "Ingresos" },
        ]
      : [
          { valor: "todos", texto: "Todos" },
          { valor: "gasto", texto: "Gastos" },
          { valor: "ingreso", texto: "Ingresos" },
        ];
  let vista = opcionesVista[0].valor === "todos" ? "todos" : "gasto";
  const botonesVista = opcionesVista.map((op) =>
    el("button", {
      type: "button",
      text: op.texto,
      onClick: () => {
        vista = op.valor;
        sincronizarVista();
        pintarLista();
      },
    })
  );
  // Subtítulo del encabezado: se adapta al período y a la pestaña activa.
  function textoSubtitulo() {
    const periodo = etiquetaPeriodo(fechaRef, tipo);
    const estim = modo === "estimado" ? " estimados" : "";
    if (vista === "gasto") return `Tus gastos${estim} de ${periodo}.`;
    if (vista === "ingreso") return `Tus ingresos${estim} de ${periodo}.`;
    return `Todos tus movimientos de ${periodo}.`;
  }
  function sincronizarVista() {
    botonesVista.forEach((b, i) => b.classList.toggle("activo", opcionesVista[i].valor === vista));
    subtitulo.textContent = textoSubtitulo();
  }
  sincronizarVista();
  const tabsVista = el("div", { class: "selector-tipo tabs-vista" }, botonesVista);

  // En escritorio vive dentro del encabezado (ver `encabezado` más abajo);
  // en móvil el propio CSS lo vuelve flotante circular en la esquina
  // inferior derecha. "Cargar comprobante" (con OCR) vive ahora solo dentro
  // del propio modal de alta (movimientoForm.js ya lo trae).
  const btnAgregar = el(
    "button",
    {
      class: "boton--primario fab-agregar",
      type: "button",
      "aria-label": "Agregar movimiento",
      onClick: () => abrirModalNuevo(),
    },
    [mas(), el("span", { class: "fab-agregar-texto", text: "Agregar" })]
  );

  // Flecha pegada a la derecha de "Agregar": despliega más formas de alta.
  // Por ahora solo la masiva (OCR de capturas del listado del banco).
  const menuAgregar = el("div", { class: "agregar-menu", role: "menu", hidden: "true" }, [
    el(
      "button",
      {
        type: "button",
        role: "menuitem",
        onClick: () => {
          cerrarMenuAgregar();
          abrirImportar();
        },
      },
      [listaIcono(), el("span", { text: "Importar movimientos" })]
    ),
  ]);
  const btnMenuAgregar = el(
    "button",
    {
      class: "boton--primario agregar-split-flecha",
      type: "button",
      "aria-label": "Más opciones para agregar",
      "aria-haspopup": "menu",
      "aria-expanded": "false",
      onClick: () => (menuAgregar.hidden ? abrirMenuAgregar() : cerrarMenuAgregar()),
    },
    [chevronAbajo()]
  );
  const agregarSplit = el("div", { class: "agregar-split" }, [btnAgregar, btnMenuAgregar, menuAgregar]);
  function alClickFueraMenu(ev) {
    if (!agregarSplit.contains(ev.target)) cerrarMenuAgregar();
  }
  function alTeclearMenu(ev) {
    if (ev.key === "Escape") cerrarMenuAgregar();
  }
  function abrirMenuAgregar() {
    menuAgregar.hidden = false;
    btnMenuAgregar.setAttribute("aria-expanded", "true");
    document.addEventListener("click", alClickFueraMenu, true);
    document.addEventListener("keydown", alTeclearMenu);
  }
  function cerrarMenuAgregar() {
    menuAgregar.hidden = true;
    btnMenuAgregar.setAttribute("aria-expanded", "false");
    document.removeEventListener("click", alClickFueraMenu, true);
    document.removeEventListener("keydown", alTeclearMenu);
  }

  const lista = el("div", { class: "lista lista-grupos" });
  const contador = el("p", { class: "contador-lista" });

  // Franja de KPIs (saldo, ingresos, gastos y pagos/gasto diario): ocupa
  // todo el ancho, entre el encabezado y la lista. En móvil reemplaza al
  // antiguo "Balance actual".
  const kpis = el("section", { class: "kpis", "aria-label": "Resumen del período" });

  // Encabezado de la página: vive sobre el fondo general, FUERA de la tarjeta.
  // A la izquierda: icono + título + contador + subtítulo. A la derecha,
  // en la misma fila: buscador, filtros y el botón "Agregar" al final.
  const encabezado = el("header", { class: "movimientos-encabezado" }, [
    tituloVista(intercambioIcono, ["Movimientos", badge], subtitulo),
    el("div", { class: "movimientos-encabezado-acciones" }, [agregarSplit]),
  ]);

  // Barra de la lista: pestañas Todos/Gastos/Ingresos + buscador + filtros,
  // en una sola tarjeta justo encima de los grupos (antes el buscador vivía
  // en el encabezado, lejos de lo que filtra).
  const barraLista = el("div", { class: "panel-tarjeta movimientos-barra" }, [
    tabsVista,
    el("div", { class: "lista-acciones" }, [
      el("div", { class: "campo-busqueda" }, [lupaIcono(), buscador]),
      btnFiltros,
      backdropFiltros,
      panelFiltros,
    ]),
  ]);

  // Cada grupo (fecha o categoría) se pinta como su propia tarjeta
  // independiente dentro de `lista`; no hay una tarjeta contenedora general.
  const principal = el("div", { class: "movimientos-principal" }, [
    barraLista,
    error,
    lista,
    contador,
  ]);
  const aside = el("aside", { class: "panel-lateral" });
  contenedor.append(
    el("div", { class: "vista-movimientos", "data-modo": modo }, [
      encabezado,
      kpis,
      el("div", { class: "movimientos-cuerpo" }, [principal, aside]),
    ])
  );

  // En escritorio "Agregar" vive en el encabezado; cuando el encabezado sale
  // de pantalla al hacer scroll, el split pasa a flotar abajo a la derecha
  // para seguir siempre visible (en móvil ya flota siempre, ver CSS).
  if ("IntersectionObserver" in window) {
    const observador = new IntersectionObserver(([entrada]) => {
      if (!encabezado.isConnected) {
        observador.disconnect();
        return;
      }
      agregarSplit.classList.toggle("agregar-split--flotante", !entrada.isIntersecting);
    });
    observador.observe(encabezado);
  }

  // La clase marca cuál svg del encabezado rota al colapsar (el icono del
  // grupo, si hay, no debe rotar).
  function chevronConClase() {
    const c = chevronAbajo();
    c.classList.add("lista-grupo-chevron");
    return c;
  }

  let categorias = [];
  let todos = [];
  const colapsados = new Set(prefs.get("gruposColapsados"));

  // icono (opcional): se pinta entre el chevron y la etiqueta — el
  // calendario en los grupos por fecha.
  // `filasWrap` es el contenedor de las filas del grupo: el toggle lo
  // muestra/oculta directamente, sin repintar la lista — repintar vaciaba
  // `lista` un instante, el documento se achicaba y el navegador movía el
  // scroll (se notaba al acoplar grupos del final de la lista).
  function grupoHeader(claveGrupo, etiqueta, movimientosGrupo, icono, filasWrap, etiquetaRelativa = null) {
    const colapsado = colapsados.has(claveGrupo);
    // El total del encabezado sigue la misma regla que los totales del
    // período: los inactivos no suman (salvo estimado + "incluir inactivos").
    const { ingresos, gastos } = calcularTotales(
      filtrarParaCalculos(movimientosGrupo, { modo, incluirInactivos: prefs.get("incluirInactivos") })
    );
    const totales = el("span", { class: "lista-grupo-total" }, [
      ingresos > 0
        ? el("span", { class: "lista-grupo-total-ingreso", text: `+ ${formatoCLP(ingresos)}` })
        : null,
      gastos > 0 || ingresos === 0
        ? el("span", { class: "lista-grupo-total-gasto", text: `− ${formatoCLP(gastos)}` })
        : null,
    ]);
    const btn = el(
      "button",
      {
        type: "button",
        class: "lista-grupo-titulo" + (colapsado ? " colapsado" : ""),
        "aria-expanded": String(!colapsado),
      },
      [
        chevronConClase(),
        icono ? el("span", { class: "lista-grupo-icono" }, [icono()]) : null,
        etiquetaRelativa ? el("span", { class: "lista-grupo-relativo", text: etiquetaRelativa }) : null,
        el("span", { class: "lista-grupo-etiqueta", text: etiqueta }),
        // Modo estimado: si todo el grupo está pagado, se indica en el
        // encabezado para que se vea aunque el grupo esté acoplado.
        modo === "estimado" &&
        movimientosGrupo.length > 0 &&
        movimientosGrupo.every((m) => m.pagado === true)
          ? el("span", { class: "lista-grupo-pagado", title: "Todos pagados" }, [check(), "Pagado"])
          : null,
        el("span", { class: "linea-boleta", "aria-hidden": "true" }),
        totales,
      ]
    );
    btn.addEventListener("click", () => {
      const ahoraColapsado = !filasWrap.hidden;
      filasWrap.hidden = ahoraColapsado;
      btn.classList.toggle("colapsado", ahoraColapsado);
      btn.setAttribute("aria-expanded", String(!ahoraColapsado));
      if (ahoraColapsado) colapsados.add(claveGrupo);
      else colapsados.delete(claveGrupo);
      prefs.set("gruposColapsados", [...colapsados]);
    });
    return { btn, colapsado };
  }

  function actualizarOpcionesCategoria() {
    const valorPrevio = selCategoria.value;
    limpiar(selCategoria);
    selCategoria.append(el("option", { value: "", text: "Todas las categorías" }));
    // Solo las categorías del modo activo: en "Real" no se listan las de
    // "Estimado" y viceversa.
    for (const c of categorias.filter((c) => c.modo === modo)) {
      selCategoria.append(el("option", { value: c.id, text: c.nombre }));
    }
    selCategoria.value = valorPrevio;
  }

  function actualizarOpcionesPersona(personas) {
    const valorPrevio = selPersona.value;
    limpiar(selPersona);
    selPersona.append(
      el("option", { value: "", text: "Todas" }),
      el("option", { value: YO, text: NOMBRE_YO }),
      ...personas.map((p) => el("option", { value: p.id, text: p.nombre }))
    );
    const sigue = [...selPersona.options].some((o) => o.value === valorPrevio);
    selPersona.value = sigue ? valorPrevio : "";
    campoPersona.style.display = personas.length ? "" : "none";
    actualizarIndicadorFiltros();
  }

  async function cargarCategorias() {
    try {
      categorias = await listarCategorias();
    } catch (e) {
      categorias = [];
    }
    actualizarOpcionesCategoria();
  }

  // Reintenta si la carga inicial falló (ej. corte de red momentáneo): sin
  // esto, categorias quedaba vacío para siempre y el formulario no dejaba
  // elegir ninguna categoría hasta cerrar y volver a abrir la pantalla.
  async function asegurarCategorias() {
    if (categorias.length === 0) await cargarCategorias();
    return categorias;
  }

  await cargarCategorias();

  if (categoriaInicial) {
    selCategoria.value = String(categoriaInicial);
    actualizarIndicadorFiltros();
  }

  // Al agregar (no al editar) se limpian los filtros que podrían esconder
  // el movimiento recién creado — de lo contrario parece que "no se guardó"
  // hasta recargar la página, cuando en realidad quedó afuera de la pestaña
  // o el filtro de categoría activos.
  function alAgregarMovimiento() {
    buscador.value = "";
    selCategoria.value = "";
    selPersona.value = "";
    selEstado.value = "";
    selPago.value = "";
    actualizarIndicadorFiltros();
    if (vista !== "todos" && opcionesVista.some((o) => o.valor === "todos")) {
      vista = "todos";
      sincronizarVista();
    }
    return recargar();
  }

  // Alta masiva (OCR de capturas del listado del banco). Se llega desde la
  // flecha junto a "Agregar" o desde "Importar varios" del formulario.
  async function abrirImportar(tipoInicial = vista === "ingreso" ? "ingreso" : "gasto") {
    const cats = await asegurarCategorias();
    importarListaMovimientos({
      modo,
      categorias: cats,
      tipoInicial,
      onGuardado: alAgregarMovimiento,
    });
  }

  // Movimiento que se está escribiendo en el formulario (vista previa).
  // null = sin formulario abierto: se muestra solo lo guardado. Un alta solo
  // suma en las tarjetas; una edición (trae `id`) reemplaza al movimiento
  // original en toda la pantalla.
  let borrador = null;

  const enRango = (m) => m.fecha_local >= rango.desde && m.fecha_local <= rango.hasta;

  function movimientosVigentes() {
    if (!borrador?.id) return todos;
    return todos.map((m) => (m.id === borrador.id ? { ...m, ...borrador } : m)).filter(enRango);
  }

  // Tarjetas Saldo / Ingresos / Gastos: los movimientos guardados más el
  // borrador, si cuenta para este período (fecha dentro del rango, monto > 0
  // y misma regla de activos que filtrarParaCalculos).
  function pintarKpis(paraTotales) {
    const cuenta =
      borrador &&
      !borrador.id &&
      borrador.monto > 0 &&
      enRango(borrador) &&
      filtrarParaCalculos([borrador], { modo, incluirInactivos: prefs.get("incluirInactivos") }).length > 0;
    montarKpis(kpis, cuenta ? [...paraTotales, borrador] : paraTotales, { modo, rango });
  }

  function vistaPrevia(b) {
    const eraEdicion = Boolean(borrador?.id);
    borrador = b;
    if (b?.id || eraEdicion) {
      const scrollPrevio = window.scrollY;
      repintarTodo();
      window.scrollTo(0, scrollPrevio);
      return;
    }
    pintarKpis(filtrarParaCalculos(todos, { modo, incluirInactivos: prefs.get("incluirInactivos") }));
  }

  async function abrirModalNuevo() {
    const cats = await asegurarCategorias();
    // Abre en el tipo de la pestaña activa; desde "Todos" queda en gasto.
    abrirMovimientoForm({
      modo,
      categorias: cats,
      tipoInicial: vista === "ingreso" ? "ingreso" : "gasto",
      onVistaPrevia: vistaPrevia,
      onGuardado: () => {
        // Las tarjetas mantienen la vista previa hasta que llegan los datos recargados.
        borrador = null;
        return alAgregarMovimiento();
      },
      onImportar: (tipo) => abrirImportar(tipo),
      onEscanearVarios: (archivos, tipo) =>
        importarComprobantes({
          modo,
          categorias: cats,
          tipoInicial: tipo,
          archivos,
          onGuardado: alAgregarMovimiento,
        }),
    });
  }

  buscador.addEventListener("input", pintarLista);
  selCategoria.addEventListener("change", () => {
    actualizarIndicadorFiltros();
    pintarLista();
  });
  selPersona.addEventListener("change", () => {
    actualizarIndicadorFiltros();
    pintarLista();
  });
  selOrden.addEventListener("change", pintarLista);
  selEstado.addEventListener("change", () => {
    actualizarIndicadorFiltros();
    pintarLista();
  });
  selPago.addEventListener("change", () => {
    actualizarIndicadorFiltros();
    pintarLista();
  });

  await recargar();

  async function recargar() {
    error.textContent = "";
    const scrollPrevio = window.scrollY;
    try {
      const [movimientos, personas] = await Promise.all([
        listarMovimientos({ ...rango, modo }),
        // El filtro es secundario: si falla, la lista se muestra igual.
        listarPersonas().catch(() => null),
      ]);
      todos = movimientos;
      borrador = null;
      if (personas) actualizarOpcionesPersona(personas);
      repintarTodo();
      window.scrollTo(0, scrollPrevio);
    } catch (e) {
      todos = [];
      borrador = null;
      limpiar(lista);
      contador.textContent = "";
      error.textContent = "No se pudo conectar. ";
      error.append(el("button", { text: "Reintentar", onClick: recargar }));
    }
  }

  // Separado de recargar(): repinta con los `todos` ya cargados, sin pedir
  // datos de nuevo a la red — lo usa el toggle de ocultar montos (shell.js).
  function repintarTodo() {
    pintarLista();
    const paraTotales = filtrarParaCalculos(movimientosVigentes(), {
      modo,
      incluirInactivos: prefs.get("incluirInactivos"),
    });
    pintarKpis(paraTotales);
    montarPanelResumen(aside, paraTotales, {
      onCategoria: (catId) =>
        montarMovimientos(contenedor, { rango, modo, tipo, fechaRef, categoriaInicial: catId, irA }),
      irA,
    });
  }

  function pintarLista() {
    limpiar(lista);
    const texto = buscador.value.trim().toLowerCase();
    const vigentes = movimientosVigentes();
    const filtrados = vigentes.filter((m) => {
      if (vista !== "todos" && m.tipo !== vista) return false;
      if (selCategoria.value && String(m.categoria_id || "") !== selCategoria.value) return false;
      // Los ingresos no tienen persona: al filtrar por una, quedan fuera.
      if (selPersona.value && (m.tipo !== "gasto" || clavePersona(m) !== selPersona.value)) return false;
      const inactivo = m.activo === false;
      if (selEstado.value === "activo" && inactivo) return false;
      if (selEstado.value === "inactivo" && !inactivo) return false;
      if (selPago.value === "pagado" && m.pagado !== true) return false;
      if (selPago.value === "pendiente" && m.pagado === true) return false;
      if (texto) {
        const hay = `${m.nombre} ${m.detalle || ""}`.toLowerCase();
        if (!hay.includes(texto)) return false;
      }
      return true;
    });

    const comparadores = {
      fecha_desc: (a, b) => (b.fecha || "").localeCompare(a.fecha || ""),
      fecha_asc: (a, b) => (a.fecha || "").localeCompare(b.fecha || ""),
      monto_desc: (a, b) => Number(b.monto) - Number(a.monto),
      monto_asc: (a, b) => Number(a.monto) - Number(b.monto),
    };
    filtrados.sort(comparadores[selOrden.value] || comparadores.fecha_desc);

    // Al ordenar por "Monto", los grupos se ordenan por el total de su
    // encabezado (magnitud del balance del grupo), no por el valor suelto de
    // cada movimiento. El orden interno de cada grupo lo sigue fijando el
    // sort de arriba (montos de mayor a menor / menor a mayor).
    function ordenarGruposPorMonto(grupos) {
      const v = selOrden.value;
      if (v !== "monto_desc" && v !== "monto_asc") return grupos;
      const totalGrupo = (g) => Math.abs(calcularTotales(g.movimientos).balance);
      const dir = v === "monto_desc" ? -1 : 1;
      return [...grupos].sort((a, b) => dir * (totalGrupo(a) - totalGrupo(b)));
    }

    // Cada grupo es una tarjeta propia: encabezado (fecha/categoría + total)
    // y, debajo, sus movimientos. Sin tarjeta contenedora general.
    function pintarGrupo(claveGrupo, etiqueta, movimientosGrupo, icono, etiquetaRelativa = null) {
      const filasWrap = el("div", { class: "lista-grupo-filas" });
      const { btn, colapsado } = grupoHeader(
        claveGrupo,
        etiqueta,
        movimientosGrupo,
        icono,
        filasWrap,
        etiquetaRelativa
      );
      filasWrap.hidden = colapsado;
      for (const m of movimientosGrupo) {
        filasWrap.append(fila(m, recargar, error, modo, asegurarCategorias, vistaPrevia));
      }
      lista.append(el("section", { class: "panel-tarjeta lista-grupo" }, [btn, filasWrap]));
    }

    badge.textContent = String(vigentes.length);
    if (vigentes.length === 0) {
      lista.append(
        el("section", { class: "panel-tarjeta" }, [
          el("p", { class: "vacio", text: "No hay movimientos en este período." }),
        ])
      );
    } else if (filtrados.length === 0) {
      lista.append(
        el("section", { class: "panel-tarjeta" }, [
          el("p", { class: "vacio", text: "Ningún movimiento coincide con la búsqueda." }),
        ])
      );
    } else if (modo === "estimado") {
      for (const grupo of ordenarGruposPorMonto(agruparPorCategoria(filtrados))) {
        // Grupos por categoría: el icono de la categoría en lugar del
        // calendario (mismo tono gris que este, ver .lista-grupo-icono).
        const cat = grupo.movimientos[0].categoria;
        pintarGrupo(`estimado:${grupo.clave}`, grupo.nombre, grupo.movimientos, () =>
          nodoIconoCategoria(cat, grupo.nombre)
        );
      }
    } else {
      for (const grupo of ordenarGruposPorMonto(agruparPorFecha(filtrados))) {
        pintarGrupo(
          `real:${grupo.clave}`,
          etiquetaDia(grupo.clave),
          grupo.movimientos,
          calendarioIcono,
          etiquetaRelativaDia(grupo.clave)
        );
      }
    }
    contador.textContent = `Mostrando ${filtrados.length} de ${vigentes.length} movimientos`;
  }

  return { repintar: repintarTodo };
}

// `onVistaPrevia` (opcional): recibe el movimiento mientras se edita.
export function fila(m, recargar, error, modo, asegurarCategorias, onVistaPrevia = null) {
  const signo = m.tipo === "ingreso" ? "+" : "−";
  const cat = m.categoria ? m.categoria.nombre : "Sin categoría";
  const color = colorMovimiento(m);
  const inactivo = m.activo === false;

  const iconoFila = el("span", { class: "fila-icono" }, [nodoIconoCategoria(m.categoria, m.nombre)]);
  // Fondo pastel (tinte suave del color de la categoría) + icono en el
  // color pleno de la categoría, para bajar el peso visual del círculo.
  iconoFila.style.background = `color-mix(in srgb, ${color} 16%, transparent)`;
  iconoFila.style.color = color;

  async function abrirEdicion() {
    const categorias = await asegurarCategorias();
    abrirMovimientoForm({ modo, categorias, movimiento: m, onGuardado: recargar, onVistaPrevia });
  }

  const borrar = el(
    "button",
    {
      class: "boton--icono",
      "aria-label": `Borrar ${m.nombre}`,
      title: "Borrar",
      onClick: async () => {
        if (!confirm(`¿Borrar "${m.nombre}"?`)) return;
        try {
          await eliminarMovimiento(m.id);
          await recargar();
        } catch (e) {
          error.textContent = "No se pudo borrar el movimiento.";
        }
      },
    },
    [basura()]
  );

  const toggleActivo = el(
    "button",
    {
      class: inactivo ? "boton--icono estado-off" : "boton--icono estado-on",
      title: inactivo ? "Activar" : "Desactivar",
      "aria-label": inactivo ? "Activar" : "Desactivar",
      onClick: async () => {
        try {
          await actualizarMovimiento(m.id, { activo: inactivo });
          await recargar();
        } catch (e) {
          error.textContent = "No se pudo cambiar el estado.";
        }
      },
    },
    [check()]
  );

  const controles = [toggleActivo, borrar];

  const metaHijos = [el("span", { class: "cat", text: cat })];
  // Modo estimado: círculo a la izquierda para marcar pagado/pendiente (antes
  // era un badge "Pendiente" junto a la categoría). Misma acción de siempre.
  let checkPagado = null;
  if (modo === "estimado") {
    checkPagado = el(
      "button",
      {
        type: "button",
        class: "fila-check" + (m.pagado ? " fila-check--pagado" : ""),
        "aria-pressed": String(m.pagado === true),
        "aria-label": m.pagado ? `Marcar como pendiente: ${m.nombre}` : `Marcar como pagado: ${m.nombre}`,
        title: m.pagado ? "Pagado (clic para marcar pendiente)" : "Pendiente (clic para marcar pagado)",
        onClick: async () => {
          try {
            await actualizarMovimiento(m.id, { pagado: !m.pagado });
            await recargar();
          } catch (e) {
            error.textContent = "No se pudo actualizar el estado.";
          }
        },
      },
      [el("span", { class: "fila-check-circulo" }, [check()])]
    );
    if (m.pagado) {
      metaHijos.push(
        el("span", { class: "fila-meta-sep", text: "·" }),
        el("span", { class: "fila-estado-pagado", text: "Pagado" })
      );
    }
  }
  // Inactivo va junto a los demás badges de estado (al lado de Pendiente),
  // no pegado al nombre.
  if (inactivo) {
    if (metaHijos.length === 1) metaHijos.push(el("span", { class: "fila-meta-sep", text: "·" }));
    metaHijos.push(el("span", { class: "mov-badge-inactivo", text: "Inactivo" }));
  }

  // Solo se nombra a la persona cuando el gasto no es propio.
  if (m.persona && m.tipo === "gasto") {
    metaHijos.push(
      el("span", { class: "fila-persona" }, [puntoPersona(m.persona.color), el("span", { text: m.persona.nombre })])
    );
  }

  const claseFila =
    `fila fila--editable tipo-${m.tipo}` +
    (checkPagado ? " fila--con-check" : "") +
    (modo === "estimado" && m.pagado ? " fila-pagada" : "") +
    (inactivo ? " fila--inactiva" : "");

  // Toda la fila abre la edición. Se ignoran los clics que nacen en los
  // controles propios (activar/desactivar, borrar, badge Pagado/Pendiente),
  // que tienen su propia acción.
  const esControl = (nodo) =>
    nodo instanceof Element && nodo.closest(".acciones, .mov-badge-estado, .fila-check");

  return el(
    "div",
    {
      class: claseFila,
      role: "button",
      tabindex: "0",
      "aria-label": `Editar ${m.nombre}`,
      onClick: (ev) => {
        if (esControl(ev.target)) return;
        abrirEdicion();
      },
      onKeydown: (ev) => {
        if (ev.target !== ev.currentTarget) return;
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          abrirEdicion();
        }
      },
    },
    [
      checkPagado,
      iconoFila,
      el("div", { class: "fila-principal" }, [
        el("span", { class: "fila-nombre-linea" }, [
          el("span", { class: "nombre", text: nombreVisible(m.nombre) }),
        ]),
      ]),
      el("span", { class: "fila-meta" }, metaHijos),
      el("div", { class: "acciones" }, controles),
      el("span", { class: "monto", text: `${signo} ${formatoCLP(m.monto)}` }),
    ]
  );
}
