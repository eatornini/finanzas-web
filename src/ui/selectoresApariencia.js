// Piezas del formulario de categoría que también usa el de persona:
// encabezados de campo, selector de color y selector de icono.
import { el, limpiar } from "./dom.js";
import { coloresSugeridos } from "../logic/coloresCategoria.js";
import { spanIconoConCarga, cargarIconosCompletos } from "./iconoCategoria.js";
import { buscarIconos } from "../logic/busquedaIconos.js";
import { etiquetaIcono, lupaIcono, paletaIcono } from "./iconos.js";

const PALETA = [
  "#c0392b", "#e67e22", "#f1c40f", "#2ecc71", "#1abc9c",
  "#3498db", "#9b59b6", "#e84393", "#7f8c8d",
];

// Encabezado de campo: badge de icono de acento + título (mismo lenguaje
// visual que las secciones del formulario de movimiento). Con `forId` se
// renderiza como <label> para que el clic enfoque el control.
export function campoCab(fabricaIcono, texto, { forId, claseIcono = "" } = {}) {
  const clase = claseIcono ? `mov-seccion-icono ${claseIcono}` : "mov-seccion-icono";
  const hijos = [
    el("span", { class: "mov-seccion-titulo" }, [
      el("span", { class: clase }, [fabricaIcono()]),
      texto,
    ]),
  ];
  return forId
    ? el("label", { class: "mov-seccion-cab", for: forId }, hijos)
    : el("div", { class: "mov-seccion-cab" }, hijos);
}

export function campoBloque(cab, control, ayuda) {
  return el("div", { class: "cat-campo" }, [
    cab,
    control,
    ayuda ? el("p", { class: "cat-campo-ayuda", text: ayuda }) : null,
  ]);
}

// `inicial`: color de partida. `elegido`: true si ya lo eligió la persona (al
// editar); si no, se aplica solo el primer color sugerido.
export function crearSelectorColor({ inicial, elegido = false }) {
  let valor = inicial || PALETA[4];
  let elegidoAMano = elegido;

  // --- Color: fila de círculos + selector personalizado al final ---
  // El elegido lleva un anillo de su propio color.
  const botonesPaleta = PALETA.map((c) => {
    const b = el("button", { type: "button", class: "cat-swatch", "aria-label": c });
    b.style.background = c;
    b.style.setProperty("--swatch-color", c);
    b.dataset.color = c;
    b.addEventListener("click", () => {
      valor = c;
      elegidoAMano = true;
      sincronizarColor();
    });
    return b;
  });

  // --- Colores sugeridos: tonos que todavía no se usan (ver
  // logic/coloresCategoria.js). ---
  const sugeridosFila = el("div", { class: "cat-swatches cat-swatches--sugeridos" });
  const sugeridosWrap = el("div", { class: "cat-sugeridos", hidden: "true" }, [
    el("p", { class: "cat-sugeridos-titulo", text: "Sugeridos · aún no los usas" }),
    sugeridosFila,
  ]);
  let botonesSugeridos = [];
  function sugerir(usados) {
    const sugerencias = coloresSugeridos(usados.filter(Boolean), 6);
    limpiar(sugeridosFila);
    botonesSugeridos = sugerencias.map((c) => {
      const b = el("button", {
        type: "button",
        class: "cat-swatch",
        "aria-label": `Color sugerido ${c}`,
        title: "Todavía no lo usas",
      });
      b.style.background = c;
      b.style.setProperty("--swatch-color", c);
      b.dataset.color = c;
      b.addEventListener("click", () => {
        valor = c;
        elegidoAMano = true;
        sincronizarColor();
      });
      sugeridosFila.append(b);
      return b;
    });
    sugeridosWrap.hidden = sugerencias.length === 0;
    if (!elegidoAMano && sugerencias[0]) {
      valor = sugerencias[0];
      inputColorCustom.value = valor;
    }
    sincronizarColor();
  }

  // Último "círculo": abre el selector de color nativo. El <input type=color>
  // se superpone transparente para que el sistema ancle el picker aquí.
  const inputColorCustom = el("input", {
    type: "color",
    class: "cat-swatch-custom-input",
    "aria-label": "Elegir un color personalizado",
    value: /^#[0-9a-fA-F]{6}$/.test(valor) ? valor : "#3498db",
  });
  inputColorCustom.addEventListener("input", () => {
    valor = inputColorCustom.value;
    elegidoAMano = true;
    sincronizarColor();
  });
  const swatchCustom = el(
    "span",
    { class: "cat-swatch cat-swatch--custom", title: "Color personalizado" },
    [inputColorCustom]
  );

  // El picker nativo de Android no siempre expone un campo de texto para
  // tipear el hex (solo tono/saturación/valor), así que agregamos uno propio.
  const inputHex = el("input", {
    type: "text",
    class: "cat-swatch-hex",
    inputmode: "text",
    maxlength: "7",
    "aria-label": "Código de color hexadecimal",
    placeholder: "#1162c3",
    value: valor,
  });
  inputHex.addEventListener("input", () => {
    const valor = inputHex.value.trim();
    const normalizado = valor.startsWith("#") ? valor : `#${valor}`;
    if (/^#[0-9a-fA-F]{6}$/.test(normalizado)) {
      valor = normalizado.toLowerCase();
      elegidoAMano = true;
      inputColorCustom.value = valor;
      sincronizarColor();
    }
  });

  const swatches = el("div", { class: "cat-colores" }, [
    sugeridosWrap,
    el("div", { class: "cat-swatches" }, [...botonesPaleta, swatchCustom, inputHex]),
  ]);

  function sincronizarColor() {
    const enSugeridos = botonesSugeridos.some((b) => b.dataset.color === valor);
    const esCustom = !PALETA.includes(valor) && !enSugeridos;
    for (const b of [...botonesPaleta, ...botonesSugeridos]) {
      b.classList.toggle("activo", b.dataset.color === valor);
    }
    swatchCustom.classList.toggle("activo", esCustom);
    if (esCustom) {
      swatchCustom.style.setProperty("--swatch-color", valor);
      swatchCustom.style.background = valor;
    } else {
      swatchCustom.style.background = "";
    }
    if (document.activeElement !== inputHex) {
      inputHex.value = valor;
    }
  }
  sincronizarColor();

  return {
    nodo: campoBloque(campoCab(paletaIcono, "Color"), swatches),
    valor: () => valor,
    // Recibe los colores en uso y ofrece los que más se distinguen de ellos.
    sugerir,
  };
}

// `populares`: [{ icono, nombre, texto? }]. Con `texto` la opción muestra esa
// letra en vez de un glifo (sirve para "sin icono").
export function crearSelectorIcono({ icono: iconoInicial = "", emoji: emojiInicial = "", populares }) {
  let icono = iconoInicial;
  let emoji = emojiInicial;

  // --- Icono: buscador + "Iconos populares" ---
  function elegirIcono(nombreIcono) {
    icono = nombreIcono;
    emoji = "";
    sincronizarGrilla();
  }

  function tilePopular({ icono: nombreIcono, nombre: etiqueta, texto }) {
    const b = el("button", { type: "button", class: "cat-icono-op", title: etiqueta }, [
      el("span", { class: "cat-icono-op-glifo" }, [
        texto ? el("span", { class: "cat-icono-op-letra", text: texto }) : spanIconoConCarga(nombreIcono),
      ]),
      el("span", { class: "cat-icono-op-nombre", text: etiqueta }),
    ]);
    b.dataset.icono = nombreIcono;
    b.addEventListener("click", () => elegirIcono(nombreIcono));
    return b;
  }

  const grilla = el(
    "div",
    { class: "cat-iconos-grilla" },
    populares.map(tilePopular)
  );
  const popularesWrap = el("div", { class: "cat-iconos-populares" }, [
    el("p", { class: "cat-iconos-populares-titulo", text: "Iconos populares" }),
    grilla,
  ]);

  const busquedaIcono = el("input", {
    type: "search",
    placeholder: "Buscar iconos…",
    "aria-label": "Buscar iconos",
  });
  const estadoBusqueda = el("p", { class: "cat-icono-busqueda-estado" });
  const grillaBusqueda = el("div", {
    class: "cat-iconos-grilla cat-iconos-grilla--busqueda",
    hidden: "true",
  });

  function sincronizarGrilla() {
    for (const b of [...grilla.children, ...grillaBusqueda.children]) {
      b.classList.toggle("activo", !emoji && b.dataset.icono === icono);
    }
  }

  let mapaCompletos = null;
  busquedaIcono.addEventListener("input", async () => {
    const consulta = busquedaIcono.value;
    limpiar(grillaBusqueda);
    grillaBusqueda.hidden = true;
    estadoBusqueda.textContent = "";
    popularesWrap.hidden = Boolean(consulta.trim());
    if (!consulta.trim()) return;

    if (!mapaCompletos) {
      estadoBusqueda.textContent = "Cargando…";
      try {
        mapaCompletos = await cargarIconosCompletos();
      } catch (e) {
        estadoBusqueda.textContent = "Necesitás conexión para buscar más íconos.";
        return;
      }
      if (busquedaIcono.value !== consulta) return; // el usuario ya escribió otra cosa
      estadoBusqueda.textContent = "";
    }

    const resultados = buscarIconos(mapaCompletos, consulta);
    if (resultados.length === 0) {
      estadoBusqueda.textContent = "Sin resultados.";
      return;
    }
    for (const { nombre: nombreIcono, caracter } of resultados) {
      const b = el("button", { type: "button", class: "cat-icono-op", title: nombreIcono }, [
        el("span", { class: "cat-icono-op-glifo" }, [
          el("span", { class: "ms-icono ms-icono--completo", text: caracter }),
        ]),
        el("span", { class: "cat-icono-op-nombre", text: nombreIcono.replace(/_/g, " ") }),
      ]);
      b.dataset.icono = nombreIcono;
      b.addEventListener("click", () => elegirIcono(nombreIcono));
      grillaBusqueda.append(b);
    }
    grillaBusqueda.hidden = false;
    sincronizarGrilla();
  });
  sincronizarGrilla();

  return {
    nodo: el("div", { class: "cat-campo" }, [
      campoCab(etiquetaIcono, "Icono"),
      el("div", { class: "cat-iconos-buscar" }, [lupaIcono(), busquedaIcono]),
      estadoBusqueda,
      grillaBusqueda,
      popularesWrap,
    ]),
    valor: () => ({ icono: emoji ? null : icono || null, emoji: emoji || null }),
  };
}
