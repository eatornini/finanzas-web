import { el, limpiar } from "./dom.js";
import { cerrarSesion } from "../auth.js";
import { prefs } from "../prefs.js";
import {
  rangoPeriodo,
  periodoAnterior,
  periodoSiguiente,
  etiquetaPeriodo,
} from "../logic/periodos.js";
import {
  flechaIzq,
  flechaDer,
  salir,
  intercambioIcono,
  tendenciaCombinadaIcono,
  etiquetasIcono,
  reporteIcono,
  engranajeIcono,
  escudoIcono,
  solIcono,
  lunaIcono,
  chevronAbajo,
  lupaIcono,
  menuIcono,
  logoAppIcono,
  ojoIcono,
  ojoTachadoIcono,
} from "./iconos.js";
import { montarMovimientos } from "./movimientosView.js";
import { montarResumen } from "./resumenView.js";
import { montarCategoriaDetalle } from "./categoriaDetalleView.js";
import { montarPersonaDetalle } from "./personaDetalleView.js";
import { montarCategorias } from "./categoriasView.js";
import { montarBuscador } from "./buscadorView.js";
import { montarReportes } from "./reportesView.js";
import { montarConfiguracion } from "./configuracionView.js";
import { montarAdmin } from "./adminView.js";
import { registrarAcceso } from "../data/perfil.js";

const VISTAS_BASE = [
  { clave: "movimientos", titulo: "Movimientos", icono: intercambioIcono, montar: montarMovimientos },
  { clave: "resumen", titulo: "Resumen", icono: tendenciaCombinadaIcono, montar: montarResumen },
  { clave: "categorias", titulo: "Categorías", icono: etiquetasIcono, montar: montarCategorias },
  { clave: "buscar", titulo: "Buscar", icono: lupaIcono, montar: montarBuscador },
  { clave: "reportes", titulo: "Reportes", icono: reporteIcono, montar: montarReportes },
  { clave: "configuracion", titulo: "Configuración", icono: engranajeIcono, montar: montarConfiguracion },
];

// Solo visible para cuentas admin (ver montarShell).
const VISTA_ADMIN = {
  clave: "admin",
  titulo: "Administración",
  icono: escudoIcono,
  montar: montarAdmin,
};

function aplicarTema(tema) {
  document.documentElement.dataset.tema = tema;
}

// La vista guardada en prefs puede quedar obsoleta (clave renombrada, dato
// corrupto, o "admin" guardada por alguien que ya no es admin); si no está
// en `vistas`, se cae a "movimientos".
function vistaValida(clave, vistas) {
  return vistas.some((v) => v.clave === clave) ? clave : "movimientos";
}

function ymdLocal(d) {
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function nombreDesdeEmail(email) {
  if (!email) return "Cuenta";
  const local = email.split("@")[0];
  const partes = local.split(/[._-]+/).filter(Boolean);
  return partes.map((p) => p[0].toUpperCase() + p.slice(1)).join(" ") || local;
}

function inicialesDesdeNombre(nombre) {
  const partes = nombre.trim().split(/\s+/);
  return ((partes[0]?.[0] || "") + (partes[1]?.[0] || "")).toUpperCase() || "?";
}

export function montarShell(contenedor, sesion, perfil) {
  limpiar(contenedor);

  // El menú "Administración" solo existe para cuentas admin.
  const VISTAS = perfil?.rol === "admin" ? [...VISTAS_BASE, VISTA_ADMIN] : VISTAS_BASE;

  // Marca de último acceso (best-effort, no bloquea el render).
  registrarAcceso();

  let tipo = prefs.get("periodoTipo");
  const fechaGuardada = prefs.get("fechaRef");
  let fechaRef = fechaGuardada ? new Date(`${fechaGuardada}T12:00:00`) : new Date();
  let activa = vistaValida(prefs.get("vistaActiva"), VISTAS);
  let modo = prefs.get("modo");
  let tema = prefs.get("tema");
  aplicarTema(tema);

  const cuerpo = el("main", { class: "cuerpo" });
  const etiqueta = el("span", { class: "periodo-label" });

  function pintarVista() {
    const rango = rangoPeriodo(fechaRef, tipo);
    etiqueta.textContent = etiquetaPeriodo(fechaRef, tipo);
    const vista = VISTAS.find((v) => v.clave === activa);
    capturarRepintar(vista.montar(cuerpo, { rango, tipo, fechaRef, modo, irA, verCategoria, verPersona }));
    renderActual = pintarVista;
  }

  // Detalle de categoría: no es una pestaña de la barra lateral, es una
  // sub-pantalla que se abre desde "Gastos por categoría" (Resumen). No
  // toca `activa` ni prefs.vistaActiva — "Volver" reconstruye exactamente
  // la pestaña de la que salió.
  function verCategoria(categoriaId) {
    function render() {
      // rango se recalcula acá adentro (no una vez al abrir el detalle):
      // las flechas de período llaman a renderActual(), que es esta función
      // mientras el detalle está abierto, y deben reflejar el período nuevo.
      const rango = rangoPeriodo(fechaRef, tipo);
      capturarRepintar(
        montarCategoriaDetalle(cuerpo, {
          rango,
          tipo,
          fechaRef,
          modo,
          categoriaId,
          volver: pintarVista,
        })
      );
    }
    renderActual = render;
    render();
  }

  // Detalle de persona: misma mecánica, desde "Gastos por persona".
  function verPersona(persona) {
    function render() {
      const rango = rangoPeriodo(fechaRef, tipo);
      capturarRepintar(
        montarPersonaDetalle(cuerpo, { rango, tipo, fechaRef, modo, persona, volver: pintarVista })
      );
    }
    renderActual = render;
    render();
  }

  // A qué función redibujar cuando cambian período/tipo/modo: la vista
  // activa normalmente, pero si hay un detalle de categoría abierto, ese
  // mismo detalle (para no expulsar a la persona a Resumen al tocar las
  // flechas de período mientras mira el detalle).
  let renderActual = pintarVista;

  // Hook opcional que cada vista puede devolver desde su `montar` (async):
  // { repintar() } — repinta con los datos que esa vista ya tiene cargados,
  // sin pedirlos de nuevo a la red. Lo usa el toggle de ocultar montos, que
  // no necesita datos frescos, solo mostrar los mismos de otra forma; antes
  // usaba renderActual() y eso disparaba un refetch completo (pantalla se
  // vaciaba y volvía a cargar en cada clic del ojo).
  let repintarActual = null;
  function capturarRepintar(resultadoMontar) {
    repintarActual = null;
    Promise.resolve(resultadoMontar).then((r) => {
      repintarActual = (r && r.repintar) || null;
    });
  }

  const ETIQUETAS_TIPO = { semana: "Sem", mes: "Mes", año: "Año" };
  const btnTipo = {};
  for (const t of ["semana", "mes", "año"]) {
    btnTipo[t] = el("button", {
      text: ETIQUETAS_TIPO[t],
      onClick: () => {
        tipo = t;
        prefs.set("periodoTipo", t);
        sincronizarTipo();
        etiqueta.textContent = etiquetaPeriodo(fechaRef, tipo);
        renderActual();
      },
    });
  }
  function sincronizarTipo() {
    for (const t of ["semana", "mes", "año"]) {
      btnTipo[t].classList.toggle("activo", tipo === t);
    }
  }

  // Real / Estimado como control segmentado: queda explícito cuál está
  // activo (antes era un switch con etiquetas a los lados).
  function elegirModo(nuevo) {
    if (modo === nuevo) return;
    modo = nuevo;
    prefs.set("modo", modo);
    sincronizarModo();
    pintarVista();
  }
  const btnModo = {};
  for (const m of ["real", "estimado"]) {
    btnModo[m] = el("button", {
      type: "button",
      text: m === "real" ? "Real" : "Estimado",
      onClick: () => elegirModo(m),
    });
  }
  function sincronizarModo() {
    for (const m of ["real", "estimado"]) {
      btnModo[m].classList.toggle("activo", modo === m);
      btnModo[m].setAttribute("aria-pressed", String(modo === m));
    }
  }
  const selectorModo = el(
    "div",
    { class: "selector-tipo selector-modo", role: "group", "aria-label": "Modo" },
    [btnModo.real, btnModo.estimado]
  );

  // Ocultar/mostrar montos: global (topbar), afecta a toda la app —
  // antes vivía solo en el encabezado de Resumen.
  let ocultarTotal = prefs.get("ocultarTotal");
  const iconoOjo = el("span", {}, [ocultarTotal ? ojoTachadoIcono() : ojoIcono()]);
  const btnOjo = el(
    "button",
    {
      class: "boton--icono boton-ojo",
      "aria-label": ocultarTotal ? "Mostrar montos" : "Ocultar montos",
      title: ocultarTotal ? "Mostrar montos" : "Ocultar montos",
      "aria-pressed": String(ocultarTotal),
      onClick: () => {
        ocultarTotal = !ocultarTotal;
        prefs.set("ocultarTotal", ocultarTotal);
        limpiar(iconoOjo);
        iconoOjo.append(ocultarTotal ? ojoTachadoIcono() : ojoIcono());
        btnOjo.setAttribute("aria-label", ocultarTotal ? "Mostrar montos" : "Ocultar montos");
        btnOjo.title = ocultarTotal ? "Mostrar montos" : "Ocultar montos";
        btnOjo.setAttribute("aria-pressed", String(ocultarTotal));
        // Repinta con los datos ya cargados de la vista actual — nunca
        // vuelve a pedirlos a la red (ver capturarRepintar más abajo).
        if (repintarActual) repintarActual();
      },
    },
    [iconoOjo]
  );

  const iconoTema = el("span", { class: "icono-tema" }, [tema === "oscuro" ? lunaIcono() : solIcono()]);
  const btnTema = el(
    "button",
    {
      class: "boton--icono boton-tema",
      "aria-label": "Cambiar tema",
      title: "Cambiar tema",
      onClick: () => {
        tema = tema === "oscuro" ? "claro" : "oscuro";
        prefs.set("tema", tema);
        aplicarTema(tema);
        limpiar(iconoTema);
        iconoTema.append(tema === "oscuro" ? lunaIcono() : solIcono());
      },
    },
    [iconoTema]
  );

  const selectorPeriodo = el("div", { class: "selector-periodo" }, [
    el("div", { class: "selector-tipo" }, [btnTipo.semana, btnTipo.mes, btnTipo["año"]]),
    el("div", { class: "navegador-periodo" }, [
      el(
        "button",
        {
          class: "boton--icono",
          "aria-label": "Período anterior",
          onClick: () => {
            fechaRef = periodoAnterior(fechaRef, tipo);
            prefs.set("fechaRef", ymdLocal(fechaRef));
            etiqueta.textContent = etiquetaPeriodo(fechaRef, tipo);
            renderActual();
          },
        },
        [flechaIzq()]
      ),
      etiqueta,
      el(
        "button",
        {
          class: "boton--icono",
          "aria-label": "Período siguiente",
          onClick: () => {
            fechaRef = periodoSiguiente(fechaRef, tipo);
            prefs.set("fechaRef", ymdLocal(fechaRef));
            etiqueta.textContent = etiquetaPeriodo(fechaRef, tipo);
            renderActual();
          },
        },
        [flechaDer()]
      ),
    ]),
  ]);

  // `periodo` opcional ({ tipo, fecha: "YYYY-MM-DD" }): además de cambiar de
  // pestaña, fija tipo y fecha de referencia (ej. "Gastos por semana" en
  // Resumen abre Movimientos en la semana tocada).
  function irA(clave, periodo) {
    if (periodo) {
      tipo = periodo.tipo;
      prefs.set("periodoTipo", tipo);
      sincronizarTipo();
      fechaRef = new Date(`${periodo.fecha}T12:00:00`);
      prefs.set("fechaRef", periodo.fecha);
    }
    activa = clave;
    prefs.set("vistaActiva", clave);
    sincronizarNav();
    pintarVista();
    cerrarDrawer();
  }

  const botonesNav = VISTAS.map((v) =>
    el(
      "button",
      { class: "nav-boton", onClick: () => irA(v.clave) },
      [el("span", { class: "nav-icono" }, [v.icono()]), v.titulo]
    )
  );
  // Barra inferior (solo móvil, ver CSS): las tres vistas más usadas y
  // "Más", que abre el mismo drawer con el menú completo.
  const CLAVES_INFERIOR = ["movimientos", "resumen", "categorias"];
  const botonesInferior = CLAVES_INFERIOR.map((clave) => {
    const v = VISTAS.find((x) => x.clave === clave);
    return el(
      "button",
      { type: "button", class: "nav-inferior-boton", "data-clave": clave, onClick: () => irA(clave) },
      [el("span", { class: "nav-icono" }, [v.icono()]), el("span", { text: v.titulo })]
    );
  });
  const btnMas = el(
    "button",
    { type: "button", class: "nav-inferior-boton", "aria-label": "Más opciones", onClick: () => abrirDrawer() },
    [el("span", { class: "nav-icono" }, [menuIcono()]), el("span", { text: "Más" })]
  );
  const navInferior = el("nav", { class: "nav-inferior", "aria-label": "Navegación principal" }, [
    ...botonesInferior,
    btnMas,
  ]);

  function sincronizarNav() {
    botonesNav.forEach((b, i) => b.classList.toggle("activo", VISTAS[i].clave === activa));
    const enInferior = CLAVES_INFERIOR.includes(activa);
    botonesInferior.forEach((b) => {
      const act = b.dataset.clave === activa;
      b.classList.toggle("activo", act);
      if (act) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    btnMas.classList.toggle("activo", !enInferior);
  }
  const nav = el("nav", { class: "nav" }, botonesNav);

  // --- Drawer (mobile): reutiliza el mismo `sidebar` de siempre, mostrado
  // como panel off-canvas en vez de fijo, disparado por el botón ☰.
  let drawerAbierto = false;
  const drawerFondo = el("div", { class: "drawer-fondo", onClick: () => cerrarDrawer() });
  function abrirDrawer() {
    if (drawerAbierto) return;
    drawerAbierto = true;
    sidebar.classList.add("abierto");
    drawerFondo.classList.add("visible");
    document.addEventListener("keydown", alTeclearDrawer);
  }
  function cerrarDrawer() {
    if (!drawerAbierto) return;
    drawerAbierto = false;
    sidebar.classList.remove("abierto");
    drawerFondo.classList.remove("visible");
    document.removeEventListener("keydown", alTeclearDrawer);
  }
  function alTeclearDrawer(ev) {
    if (ev.key === "Escape") cerrarDrawer();
  }

  const btnMenu = el(
    "button",
    { class: "boton--icono boton-menu", "aria-label": "Abrir menú", onClick: () => abrirDrawer() },
    [menuIcono()]
  );

  const email = sesion?.user?.email || "";
  const nombre = nombreDesdeEmail(email);
  const iniciales = inicialesDesdeNombre(nombre);

  const perfilNodo = el("div", { class: "perfil" }, [
    el("span", { class: "perfil-avatar", text: iniciales }),
    el("div", { class: "perfil-info" }, [
      el("span", { class: "perfil-nombre", text: nombre }),
      el("span", { class: "perfil-email", text: email }),
    ]),
    chevronAbajo(),
  ]);

  const btnSalir = el(
    "button",
    { class: "boton-salir", onClick: () => cerrarSesion() },
    [salir(), "Salir"]
  );

  const sidebar = el("aside", { class: "sidebar" }, [
    el("div", { class: "marca" }, [
      el("span", { class: "marca-logo" }, [logoAppIcono()]),
      el("div", { class: "marca-texto" }, [
        el("span", { class: "marca-nombre", text: "Finanzas" }),
        el("span", { class: "marca-lema", text: "Controla tu dinero" }),
      ]),
      btnTema,
    ]),
    nav,
    el("div", { class: "sidebar-pie" }, [perfilNodo, btnSalir]),
  ]);

  const topbar = el("header", { class: "topbar" }, [
    el("div", { class: "topbar-contenido" }, [
      el("div", { class: "topbar-marca-movil" }, [btnMenu, el("span", { class: "marca-movil", text: "Finanzas" })]),
      selectorPeriodo,
      el("div", { class: "topbar-derecha" }, [btnOjo, selectorModo]),
    ]),
  ]);

  const piePagina = el("footer", { class: "pie-app" }, [
    el("span", { text: "Finanzas v3.75" }),
    el("span", { class: "pie-punto", text: "·" }),
    el("span", { text: "Tus datos están seguros" }),
  ]);

  const principal = el("div", { class: "principal" }, [topbar, cuerpo, piePagina]);
  const app = el("div", { class: "app" }, [sidebar, drawerFondo, principal, navInferior]);

  contenedor.append(app);
  sincronizarTipo();
  sincronizarModo();
  sincronizarNav();
  pintarVista();
}
