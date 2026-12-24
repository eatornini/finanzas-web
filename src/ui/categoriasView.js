import { el, limpiar } from "./dom.js";
import { listarCategorias, actualizarCategoria, eliminarCategoria } from "../data/categorias.js";
import {
  listarPersonas,
  actualizarPersona,
  contarGastosPersona,
  eliminarPersona,
  personasConIcono,
  datosYo,
} from "../data/personas.js";
import { abrirPersonaForm } from "./personaForm.js";
import { avatarPersona } from "./avatarPersona.js";
import { abrirCategoriaForm } from "./categoriaForm.js";
import { nodoIconoCategoria } from "./iconoCategoria.js";
import { prefs } from "../prefs.js";
import {
  lapiz,
  basura,
  flechaArribaCirculo,
  flechaAbajoCirculo,
  etiquetasIcono,
  lupaIcono,
  puntosIcono,
  usuarioMasIcono,
  mas,
} from "./iconos.js";
import { tituloVista } from "./tituloVista.js";

// Listener global (cerrar menús al hacer clic fuera) del montaje anterior:
// la vista se re-monta al navegar y hay que quitar el anterior para no
// acumular listeners muertos.
let removerCierreMenus = null;

export function montarCategorias(contenedor) {
  limpiar(contenedor);
  const modo = prefs.get("modo");
  let todas = [];
  const normalizados = new Set();
  let filtroTexto = "";
  let filtroTipo = "gasto"; // gasto | ingreso | persona (pestañas)
  let personas = null; // null: sin cargar, o la tabla no existe

  const error = el("p", { class: "error", role: "alert" });
  const cuerpo = el("div", { class: "categorias-cuerpo" });
  const abrirNueva = () => {
    if (filtroTipo === "persona") {
      abrirPersonaForm({ personas: personas || [], onGuardado: recargarPersonas });
      return;
    }
    abrirCategoriaForm({
      modoInicial: modo,
      tipoInicial: filtroTipo,
      categoriasExistentes: todas,
      onGuardado: recargar,
    });
  };

  const textoNueva = el("span", { text: "Nueva categoría" });
  const btnNueva = el("button", { class: "boton--primario categorias-btn-nueva", onClick: abrirNueva }, [
    mas(),
    textoNueva,
  ]);
  const subtitulo = el("p", {});

  const cabecera = el("div", { class: "categorias-cabecera" }, [
    el("div", { class: "categorias-cabecera-texto" }, [
      tituloVista(
        etiquetasIcono,
        "Categorías",
        subtitulo
      ),
    ]),
    btnNueva,
  ]);

  const inputBuscar = el("input", {
    type: "search",
    placeholder: "Buscar categoría...",
    "aria-label": "Buscar categoría",
    onInput: (e) => {
      filtroTexto = e.target.value.trim().toLowerCase();
      render();
    },
  });
  // Pestañas Gastos / Ingresos / Personas con su cantidad (reemplazan al desplegable
  // "Todas" y a las tarjetas con los totales).
  const TABS = { gasto: "Gastos", ingreso: "Ingresos", persona: "Personas" };
  const conteoTab = {};
  for (const t of Object.keys(TABS)) conteoTab[t] = el("span", { class: "categorias-tab-conteo" });
  const tabs = Object.keys(TABS).map((t) =>
    el(
      "button",
      {
        type: "button",
        "data-tipo": t,
        onClick: () => {
          filtroTipo = t;
          render();
        },
      },
      [el("span", { text: TABS[t] }), conteoTab[t]]
    )
  );
  const selectorTabs = el(
    "div",
    { class: "selector-tipo categorias-tabs", role: "group", "aria-label": "Tipo de categoría" },
    tabs
  );
  const barraBuscar = el("div", { class: "panel-tarjeta categorias-barra-buscar" }, [
    selectorTabs,
    el("div", { class: "campo-busqueda" }, [lupaIcono(), inputBuscar]),
  ]);

  contenedor.append(cabecera, error, barraBuscar, cuerpo);

  // Cerrar los menús "⋮" abiertos al hacer clic en cualquier otro lugar.
  if (removerCierreMenus) removerCierreMenus();
  const alClickDocumento = (e) => {
    if (!e.target.closest(".categoria-tarjeta-menu")) cerrarMenus();
  };
  const alTeclaDocumento = (e) => {
    if (e.key === "Escape") cerrarMenus();
  };
  document.addEventListener("click", alClickDocumento);
  document.addEventListener("keydown", alTeclaDocumento);
  removerCierreMenus = () => {
    document.removeEventListener("click", alClickDocumento);
    document.removeEventListener("keydown", alTeclaDocumento);
  };

  recargar();
  recargarPersonas();

  // Las personas se cargan aparte: si fallan, las categorías siguen andando.
  async function recargarPersonas() {
    if (filtroTipo === "persona") error.textContent = "";
    try {
      personas = await listarPersonas();
      render();
    } catch (e) {
      if (filtroTipo === "persona") error.textContent = "No se pudieron cargar las personas.";
    }
  }

  async function recargar() {
    error.textContent = "";
    try {
      todas = await listarCategorias();
      if (await normalizarTodo()) return; // normalizarOrden ya relanzó recargar()
      render();
    } catch (e) {
      error.textContent = "No se pudieron cargar las categorías.";
    }
  }

  function grupoOrdenado(tipo) {
    return todas
      .filter((c) => c.modo === modo && c.tipo === tipo)
      .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre));
  }

  async function normalizarTodo() {
    for (const tipo of ["gasto", "ingreso"]) {
      const grupo = grupoOrdenado(tipo);
      if (grupo.length > 1 && (await normalizarOrden(grupo, `${modo}-${tipo}`))) return true;
    }
    return false;
  }

  async function normalizarOrden(grupo, clave) {
    // Si el grupo nunca se reordenó, todos los "orden" valen 0 y ↑/↓ no puede
    // intercambiar. Se asigna orden = índice una sola vez.
    const ordenes = grupo.map((c) => c.orden);
    const hayDuplicados = new Set(ordenes).size !== ordenes.length;
    if (!hayDuplicados || normalizados.has(clave)) return false;
    normalizados.add(clave);
    try {
      await Promise.all(
        grupo.map((c, i) => (c.orden === i ? null : actualizarCategoria(c.id, { orden: i })))
      );
      await recargar();
      return true;
    } catch (e) {
      error.textContent = "No se pudo ordenar las categorías.";
      return false;
    }
  }

  function cerrarMenus() {
    for (const m of cuerpo.querySelectorAll(".categoria-menu:not([hidden])")) m.hidden = true;
  }

  function coincide(c) {
    return !filtroTexto || c.nombre.toLowerCase().includes(filtroTexto);
  }

  function render() {
    cerrarMenus();
    limpiar(cuerpo);

    const enPersonas = filtroTipo === "persona";
    textoNueva.textContent = enPersonas ? "Nueva persona" : "Nueva categoría";
    subtitulo.textContent = enPersonas
      ? "A quién corresponde cada gasto, en Real y Estimado."
      : `Organiza las categorías del modo ${modo === "estimado" ? "Estimado" : "Real"}.`;
    inputBuscar.placeholder = enPersonas ? "Buscar persona..." : "Buscar categoría...";
    inputBuscar.setAttribute("aria-label", enPersonas ? "Buscar persona" : "Buscar categoría");

    for (const b of tabs) {
      if (b.dataset.tipo === "persona") b.style.display = personas ? "" : "none";
      const activo = b.dataset.tipo === filtroTipo;
      b.classList.toggle("activo", activo);
      b.setAttribute("aria-pressed", String(activo));
      const elementos =
        b.dataset.tipo === "persona"
          ? [datosYo(), ...(personas || []).filter((p) => !p.archivada)]
          : grupoOrdenado(b.dataset.tipo);
      conteoTab[b.dataset.tipo].textContent = String(elementos.filter(coincide).length);
    }

    if (enPersonas) {
      renderPersonas();
      return;
    }

    const grupo = grupoOrdenado(filtroTipo);
    const visibles = grupo.filter(coincide);
    const otroTipo = filtroTipo === "gasto" ? "ingreso" : "gasto";
    const enOtro = filtroTexto ? grupoOrdenado(otroTipo).filter(coincide).length : 0;

    if (filtroTexto && visibles.length === 0) {
      cuerpo.append(
        el("div", { class: "categorias-vacio" }, [
          el("p", { class: "vacio", text: `No hay categorías de ${filtroTipo === "gasto" ? "gasto" : "ingreso"} con "${inputBuscar.value.trim()}".` }),
          enOtro
            ? el("button", {
                type: "button",
                class: "enlace-ver",
                text: `Ver ${enOtro} en ${otroTipo === "gasto" ? "Gastos" : "Ingresos"}`,
                onClick: () => {
                  filtroTipo = otroTipo;
                  render();
                },
              })
            : null,
        ])
      );
      return;
    }

    const tiles = visibles.map((c) => tarjeta(c, grupo));
    // Al final de la grilla, un acceso para crear otra del mismo tipo.
    if (!filtroTexto) {
      tiles.push(
        el("button", { type: "button", class: "categoria-tarjeta categoria-tarjeta--nueva", onClick: abrirNueva }, [
          el("span", { class: "categoria-tarjeta-icono" }, [mas()]),
          el("span", { class: "categoria-tarjeta-nombre", text: "Nueva categoría" }),
        ])
      );
    }
    cuerpo.append(el("div", { class: "categorias-grid" }, tiles));
    cuerpo.append(
      el("p", {
        class: "categorias-ayuda",
        text: "Toca una categoría para editarla. Con ⋮ puedes subirla o bajarla: ese orden es el que se usa al agregar un movimiento.",
      })
    );
  }

  function renderPersonas() {
    const activas = personas.filter((p) => !p.archivada);
    const archivadas = personas.filter((p) => p.archivada && coincide(p));
    const conIcono = personasConIcono();
    const yo = datosYo();

    const editar = (p) => abrirPersonaForm({ persona: p, personas, onGuardado: recargarPersonas });
    // Sin la migración 011 no hay dónde guardar la apariencia de "Yo".
    const editarYo = conIcono
      ? () => abrirPersonaForm({ persona: yo, personas, esYo: true, onGuardado: recargarPersonas })
      : null;

    const tiles = [];
    if (coincide(yo)) {
      tiles.push(
        tarjetaBase(
          avatarPersona(yo, "categoria-tarjeta-icono"),
          yo.nombre,
          editarYo,
          editarYo ? menu(yo.nombre, [["Editar", lapiz, false, editarYo]]) : null
        )
      );
    }
    for (const p of activas.filter(coincide)) {
      const i = activas.indexOf(p);
      tiles.push(
        tarjetaBase(
          avatarPersona(p, "categoria-tarjeta-icono"),
          p.nombre,
          () => editar(p),
          menu(p.nombre, [
            ...(conIcono
              ? [
                  ["Subir", flechaArribaCirculo, i <= 0, () => moverPersona(activas, i, i - 1)],
                  ["Bajar", flechaAbajoCirculo, i === activas.length - 1, () => moverPersona(activas, i, i + 1)],
                ]
              : []),
            ["Editar", lapiz, false, () => editar(p)],
            ["Eliminar", basura, false, () => quitarPersona(p), true],
          ])
        )
      );
    }
    if (!filtroTexto) {
      tiles.push(
        el("button", { type: "button", class: "categoria-tarjeta categoria-tarjeta--nueva", onClick: abrirNueva }, [
          el("span", { class: "categoria-tarjeta-icono" }, [usuarioMasIcono()]),
          el("span", { class: "categoria-tarjeta-nombre", text: "Nueva persona" }),
        ])
      );
    }

    if (!tiles.length && !archivadas.length) {
      cuerpo.append(
        el("div", { class: "categorias-vacio" }, [
          el("p", { class: "vacio", text: `No hay personas con "${inputBuscar.value.trim()}".` }),
        ])
      );
      return;
    }
    if (tiles.length) cuerpo.append(el("div", { class: "categorias-grid" }, tiles));
    if (archivadas.length) {
      cuerpo.append(
        el("h3", { class: "personas-archivadas-titulo", text: "Archivadas" }),
        el(
          "div",
          { class: "categorias-grid" },
          archivadas.map((p) => {
            const t = tarjetaBase(
              avatarPersona(p, "categoria-tarjeta-icono"),
              p.nombre,
              () => editar(p),
              menu(p.nombre, [
                ["Restaurar", flechaArribaCirculo, false, () => archivarPersona(p, false)],
                ["Editar", lapiz, false, () => editar(p)],
              ])
            );
            t.classList.add("categoria-tarjeta--archivada");
            return t;
          })
        )
      );
    }
    cuerpo.append(
      el("p", {
        class: "categorias-ayuda",
        text: conIcono
          ? "Toca una persona para cambiar su nombre, color o icono. La asignas al agregar o editar un gasto, en “¿De quién es el gasto?”."
          : "Toca una persona para cambiar su nombre o color. La asignas al agregar o editar un gasto, en “¿De quién es el gasto?”.",
      })
    );
  }

  async function moverPersona(activas, desde, hasta) {
    const orden = [...activas];
    orden.splice(hasta, 0, ...orden.splice(desde, 1));
    try {
      await Promise.all(orden.map((p, i) => (p.orden === i ? null : actualizarPersona(p.id, { orden: i }))));
      await recargarPersonas();
    } catch (e) {
      error.textContent = "No se pudo reordenar.";
    }
  }

  async function archivarPersona(p, archivada) {
    try {
      await actualizarPersona(p.id, { archivada });
      await recargarPersonas();
    } catch (e) {
      error.textContent = archivada ? "No se pudo archivar a la persona." : "No se pudo restaurar a la persona.";
    }
  }

  // Con gastos a su nombre se archiva, para no perder el historial.
  async function quitarPersona(p) {
    try {
      const n = await contarGastosPersona(p.id);
      if (n > 0) {
        const gastos = n === 1 ? "1 gasto" : `${n} gastos`;
        if (
          confirm(
            `${p.nombre} tiene ${gastos}. Se archivará: no aparecerá al agregar gastos y su historial se conserva. ¿Continuar?`
          )
        ) {
          await archivarPersona(p, true);
        }
        return;
      }
      if (!confirm(`¿Eliminar a ${p.nombre}?`)) return;
      await eliminarPersona(p.id);
      await recargarPersonas();
    } catch (e) {
      error.textContent = "No se pudo eliminar a la persona.";
    }
  }

  function tarjeta(c, grupo) {
    const indice = grupo.indexOf(c);

    // Mismo lenguaje visual que la lista de Movimientos: círculo con fondo
    // pastel (tinte suave del color de la categoría) + icono en el color pleno.
    const icono = el("span", { class: "categoria-tarjeta-icono" }, [nodoIconoCategoria(c)]);
    if (c.color) {
      icono.style.background = `color-mix(in srgb, ${c.color} 16%, transparent)`;
      icono.style.color = c.color;
    }

    const abrirEdicion = () =>
      abrirCategoriaForm({ categoria: c, modoInicial: modo, categoriasExistentes: todas, onGuardado: recargar });

    return tarjetaBase(icono, c.nombre, abrirEdicion, menuAcciones(c, grupo, indice));
  }

  // Tarjeta común a categorías y personas. Sin `abrirEdicion` no es editable.
  function tarjetaBase(icono, nombre, abrirEdicion, menuNodo) {
    const contenido = [icono, el("span", { class: "categoria-tarjeta-nombre", text: nombre }), menuNodo];
    if (!abrirEdicion) return el("div", { class: "categoria-tarjeta categoria-tarjeta--fija" }, contenido);
    return el(
      "div",
      {
        class: "categoria-tarjeta",
        role: "button",
        tabindex: "0",
        onClick: (e) => {
          // El menú "⋮" tiene sus propios manejadores.
          if (e.target.closest(".categoria-tarjeta-menu")) return;
          abrirEdicion();
        },
        onKeydown: (e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            abrirEdicion();
          }
        },
      },
      contenido
    );
  }

  // Menú "⋮". `acciones`: [etiqueta, icono, deshabilitado, acción, peligro].
  function menu(nombre, acciones) {
    const popover = el("div", { class: "categoria-menu", hidden: "true", role: "menu" });

    const btnMenu = el(
      "button",
      {
        class: "boton--icono categoria-tarjeta-menu-boton",
        "aria-label": `Acciones de ${nombre}`,
        "aria-haspopup": "true",
        title: "Acciones",
        onClick: (e) => {
          e.stopPropagation();
          const abrir = popover.hidden;
          cerrarMenus();
          popover.hidden = !abrir;
        },
      },
      [puntosIcono()]
    );

    const item = (label, fabricaIcono, deshabilitado, accion, peligro = false) => {
      const b = el(
        "button",
        {
          class: `categoria-menu-item${peligro ? " categoria-menu-item--peligro" : ""}`,
          type: "button",
          role: "menuitem",
          onClick: (e) => {
            e.stopPropagation();
            popover.hidden = true;
            accion();
          },
        },
        [fabricaIcono(), el("span", { text: label })]
      );
      if (deshabilitado) b.disabled = true;
      return b;
    };

    popover.append(...acciones.map((a) => item(...a)));
    return el("div", { class: "categoria-tarjeta-menu" }, [btnMenu, popover]);
  }

  function menuAcciones(c, grupo, indice) {
    return menu(c.nombre, [
      ["Subir", flechaArribaCirculo, indice <= 0, () => intercambiarOrden(c, grupo[indice - 1])],
      ["Bajar", flechaAbajoCirculo, indice === grupo.length - 1, () => intercambiarOrden(c, grupo[indice + 1])],
      [
        "Editar",
        lapiz,
        false,
        () => abrirCategoriaForm({ categoria: c, modoInicial: modo, categoriasExistentes: todas, onGuardado: recargar }),
      ],
      [
        "Eliminar",
        basura,
        false,
        async () => {
          if (!confirm(`¿Borrar "${c.nombre}"? Los movimientos quedarán sin categoría.`)) return;
          try {
            await eliminarCategoria(c.id);
            await recargar();
          } catch (e) {
            error.textContent = "No se pudo borrar la categoría.";
          }
        },
        true,
      ],
    ]);
  }

  async function intercambiarOrden(a, b) {
    if (!a || !b) return;
    try {
      await actualizarCategoria(a.id, { orden: b.orden });
      await actualizarCategoria(b.id, { orden: a.orden });
      await recargar();
    } catch (e) {
      error.textContent = "No se pudo reordenar.";
    }
  }
}
