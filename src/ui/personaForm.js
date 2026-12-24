// Alta y edición de una persona (a quién corresponde un gasto). Se abre desde
// el formulario de movimiento y desde Configuración.
import { el } from "./dom.js";
import { montarModal } from "./modal.js";
import { crearPersona, actualizarPersona } from "../data/personas.js";
import { coloresSugeridos } from "../logic/coloresCategoria.js";
import { errorNombrePersona, normalizarNombrePersona } from "../logic/personas.js";
import { usuariosIcono } from "./iconos.js";

export function abrirPersonaForm({ persona = null, personas = [], onGuardado }) {
  const edicion = Boolean(persona);
  const otras = personas.filter((p) => p.id !== persona?.id);
  const sugeridos = coloresSugeridos(otras.map((p) => p.color), 8);
  const colores =
    persona?.color && !sugeridos.includes(persona.color) ? [persona.color, ...sugeridos] : sugeridos;
  let color = persona?.color || colores[0];

  const error = el("p", { class: "error", role: "alert" });
  const nombre = el("input", {
    id: "persona-nombre",
    required: "true",
    maxlength: "40",
    autocomplete: "off",
    placeholder: "Ej. Esposa",
    value: persona?.nombre || "",
  });

  const swatches = colores.map((c) => {
    const b = el("button", { type: "button", class: "cat-swatch", "aria-label": `Usar color ${c}` });
    b.style.background = c;
    b.style.setProperty("--swatch-color", c);
    b.addEventListener("click", () => {
      color = c;
      sincronizarColor();
    });
    return b;
  });
  function sincronizarColor() {
    swatches.forEach((b, i) => {
      b.classList.toggle("activo", colores[i] === color);
      b.setAttribute("aria-pressed", String(colores[i] === color));
    });
  }
  sincronizarColor();

  const btnGuardar = el("button", {
    type: "submit",
    form: "form-persona",
    class: "boton--primario",
    text: edicion ? "Guardar cambios" : "Agregar",
  });

  const form = el(
    "form",
    {
      id: "form-persona",
      onSubmit: async (ev) => {
        ev.preventDefault();
        error.textContent = errorNombrePersona(nombre.value, otras) || "";
        if (error.textContent) return;
        btnGuardar.disabled = true;
        const datos = { nombre: normalizarNombrePersona(nombre.value), color };
        try {
          const guardada = edicion
            ? await actualizarPersona(persona.id, datos)
            : await crearPersona(datos);
          cerrar();
          onGuardado?.(guardada);
        } catch (e) {
          error.textContent =
            e?.code === "23505" ? "Ya tienes una persona con ese nombre." : "No se pudo guardar la persona.";
          btnGuardar.disabled = false;
        }
      },
    },
    [
      el("div", { class: "cat-form" }, [
        el("div", { class: "cat-campo" }, [
          el("label", { class: "mov-seccion-titulo", for: "persona-nombre", text: "Nombre" }),
          nombre,
        ]),
        el("div", { class: "cat-campo" }, [
          el("span", { class: "mov-seccion-titulo", text: "Color" }),
          el("div", { class: "cat-swatches", role: "group", "aria-label": "Color" }, swatches),
        ]),
      ]),
      error,
    ]
  );

  const { cerrar } = montarModal({
    titulo: edicion ? "Editar persona" : "Nueva persona",
    subtitulo: "Podrás asignarle gastos y ver cuánto suma.",
    icono: usuariosIcono,
    contenido: form,
    acciones: [el("button", { type: "button", text: "Cancelar", onClick: () => cerrar() }), btnGuardar],
  });
}
