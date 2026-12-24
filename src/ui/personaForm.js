// Alta y edición de una persona (a quién corresponde un gasto). Se abre desde
// el formulario de movimiento y desde Categorías > Personas. Usa los mismos
// selectores de color e icono que el formulario de categoría.
import { el } from "./dom.js";
import { montarModal } from "./modal.js";
import { crearPersona, actualizarPersona, guardarYo, personasConIcono } from "../data/personas.js";
import { errorNombrePersona, normalizarNombrePersona, NOMBRE_YO } from "../logic/personas.js";
import { campoCab, campoBloque, crearSelectorColor, crearSelectorIcono } from "./selectoresApariencia.js";
import { usuariosIcono, notaIcono, mas } from "./iconos.js";

const ICONOS_POPULARES = [
  { icono: "", nombre: "Inicial", texto: "A" },
  { icono: "person", nombre: "Persona" },
  { icono: "woman", nombre: "Mujer" },
  { icono: "man", nombre: "Hombre" },
  { icono: "girl", nombre: "Niña" },
  { icono: "boy", nombre: "Niño" },
  { icono: "child_care", nombre: "Bebé" },
  { icono: "family_restroom", nombre: "Familia" },
  { icono: "favorite", nombre: "Pareja" },
  { icono: "pets", nombre: "Mascota" },
];

// `esYo`: edita la apariencia de "Yo" (el nombre no cambia).
export function abrirPersonaForm({ persona = null, personas = [], esYo = false, onGuardado }) {
  const edicion = Boolean(persona);
  const otras = personas.filter((p) => !persona || p.id !== persona.id);
  const conIcono = personasConIcono();

  const error = el("p", { class: "error", role: "alert" });
  const nombre = el("input", {
    id: "persona-nombre",
    required: "true",
    maxlength: "40",
    autocomplete: "off",
    placeholder: "Ej. Esposa",
    value: persona?.nombre || "",
  });
  if (esYo) nombre.disabled = true;

  // El color por defecto de "Yo" es el acento de la app, no un hex.
  const colorPropio = /^#[0-9a-f]{6}$/i.test(persona?.color || "") ? persona.color.toLowerCase() : null;
  const selectorColor = crearSelectorColor({ inicial: colorPropio, elegido: Boolean(colorPropio) });
  selectorColor.sugerir(otras.map((p) => p.color));
  const selectorIcono = conIcono
    ? crearSelectorIcono({ icono: persona?.icono || "", populares: ICONOS_POPULARES })
    : null;

  const btnGuardar = el(
    "button",
    { type: "submit", form: "form-persona", class: "boton--primario" },
    edicion ? ["Guardar"] : [mas(), el("span", { text: "Crear persona" })]
  );

  const form = el(
    "form",
    {
      id: "form-persona",
      class: "cat-form-wrap",
      onSubmit: async (ev) => {
        ev.preventDefault();
        error.textContent = (!esYo && errorNombrePersona(nombre.value, otras)) || "";
        if (error.textContent) return;
        btnGuardar.disabled = true;
        const apariencia = {
          color: selectorColor.valor(),
          ...(selectorIcono ? { icono: selectorIcono.valor().icono } : {}),
        };
        const datos = { nombre: normalizarNombrePersona(nombre.value), ...apariencia };
        // Las nuevas van al final de la lista.
        const orden = Math.max(-1, ...otras.map((p) => p.orden ?? 0)) + 1;
        try {
          const guardada = esYo
            ? await guardarYo(apariencia)
            : edicion
            ? await actualizarPersona(persona.id, datos)
            : await crearPersona({ ...datos, orden });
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
        campoBloque(
          campoCab(notaIcono, "Nombre", { forId: "persona-nombre" }),
          nombre,
          esYo ? `“${NOMBRE_YO}” eres tú: los gastos quedan a tu nombre si no eliges a otra persona.` : null
        ),
        selectorColor.nodo,
        selectorIcono?.nodo,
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
    claseExtra: "modal-panel--ancho modal-panel--lateral",
    claseOverlay: "modal-overlay--lateral",
  });
}
