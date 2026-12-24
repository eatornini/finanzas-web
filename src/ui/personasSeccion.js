// Sección "Personas" de Configuración: a quién se le pueden asignar gastos.
import { el, limpiar } from "./dom.js";
import {
  listarPersonas,
  actualizarPersona,
  contarGastosPersona,
  eliminarPersona,
} from "../data/personas.js";
import { NOMBRE_YO, COLOR_YO } from "../logic/personas.js";
import { abrirPersonaForm } from "./personaForm.js";
import { iconoTitulo } from "./tituloVista.js";
import { usuariosIcono, mas, lapiz, basura } from "./iconos.js";

export function puntoPersona(color) {
  const punto = el("span", { class: "persona-punto", "aria-hidden": "true" });
  punto.style.background = color;
  return punto;
}

export async function montarSeccionPersonas(seccion) {
  const aviso = el("p", { class: "aviso", role: "status" });
  const error = el("p", { class: "error", role: "alert" });
  const lista = el("ul", { class: "personas-lista" });
  let personas = [];

  const btnAgregar = el(
    "button",
    {
      type: "button",
      class: "boton--secundario",
      onClick: () => abrirPersonaForm({ personas, onGuardado: () => cargar() }),
    },
    [mas(), el("span", { text: "Agregar persona" })]
  );

  seccion.append(
    el("h3", {}, [iconoTitulo(usuariosIcono), "Personas"]),
    el("p", {
      class: "config-color-ayuda",
      text: "A quién corresponde cada gasto. Los gastos nuevos quedan a tu nombre si no eliges a otra persona.",
    }),
    lista,
    btnAgregar,
    aviso,
    error
  );

  async function quitar(p) {
    aviso.textContent = "";
    error.textContent = "";
    try {
      const n = await contarGastosPersona(p.id);
      if (n > 0) {
        const gastos = n === 1 ? "1 gasto" : `${n} gastos`;
        if (!confirm(`${p.nombre} tiene ${gastos}. Se archivará: no aparecerá al agregar gastos y su historial se conserva. ¿Continuar?`)) return;
        await actualizarPersona(p.id, { archivada: true });
        aviso.textContent = `${p.nombre} quedó en archivadas.`;
      } else {
        if (!confirm(`¿Eliminar a ${p.nombre}?`)) return;
        await eliminarPersona(p.id);
      }
      await cargar();
    } catch {
      error.textContent = "No se pudo quitar a la persona.";
    }
  }

  async function restaurar(p) {
    error.textContent = "";
    aviso.textContent = "";
    try {
      await actualizarPersona(p.id, { archivada: false });
      await cargar();
    } catch {
      error.textContent = "No se pudo restaurar a la persona.";
    }
  }

  function filaPersona(p) {
    const acciones = p.archivada
      ? [el("button", { type: "button", class: "enlace-ver", text: "Restaurar", onClick: () => restaurar(p) })]
      : [
          el(
            "button",
            {
              type: "button",
              class: "boton--icono",
              "aria-label": `Editar ${p.nombre}`,
              title: "Editar",
              onClick: () => abrirPersonaForm({ persona: p, personas, onGuardado: () => cargar() }),
            },
            [lapiz()]
          ),
          el(
            "button",
            {
              type: "button",
              class: "boton--icono",
              "aria-label": `Quitar ${p.nombre}`,
              title: "Quitar",
              onClick: () => quitar(p),
            },
            [basura()]
          ),
        ];
    return el("li", { class: "personas-item" + (p.archivada ? " personas-item--archivada" : "") }, [
      puntoPersona(p.color),
      el("span", { class: "personas-nombre", text: p.nombre }),
      p.archivada ? el("span", { class: "personas-nota", text: "Archivada" }) : null,
      el("span", { class: "personas-acciones" }, acciones),
    ]);
  }

  async function cargar() {
    try {
      const filas = await listarPersonas();
      // Sin la migración 010 no hay nada que administrar.
      seccion.hidden = filas === null;
      personas = filas || [];
      limpiar(lista);
      lista.append(
        el("li", { class: "personas-item" }, [
          puntoPersona(COLOR_YO),
          el("span", { class: "personas-nombre", text: NOMBRE_YO }),
          el("span", { class: "personas-nota", text: "Por defecto" }),
        ]),
        ...personas.map(filaPersona)
      );
    } catch {
      error.textContent = "No se pudieron cargar las personas.";
    }
  }

  await cargar();
}
