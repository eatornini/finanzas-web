import { el } from "./dom.js";
import { montarModal } from "./modal.js";
import { crearCategoria, actualizarCategoria, listarCategorias } from "../data/categorias.js";
import { campoCab, campoBloque, crearSelectorColor, crearSelectorIcono } from "./selectoresApariencia.js";
import {
  etiquetaIcono,
  notaIcono,
  circuloFlechaAbajo,
  billeteraIcono,
  mas,
} from "./iconos.js";

// Selección curada para "Iconos populares": nombre amigable + icono
// Material Symbols (todos en el subset chico, siempre cargado).
const ICONOS_POPULARES = [
  { icono: "restaurant", nombre: "Alimentos" },
  { icono: "directions_car", nombre: "Transporte" },
  { icono: "home", nombre: "Hogar" },
  { icono: "health_and_safety", nombre: "Salud" },
  { icono: "savings", nombre: "Ahorro" },
  { icono: "shopping_cart", nombre: "Compras" },
  { icono: "school", nombre: "Educación" },
  { icono: "flight", nombre: "Viajes" },
  { icono: "fitness_center", nombre: "Deporte" },
  { icono: "category", nombre: "Otros" },
];

export function abrirCategoriaForm({
  categoria = null,
  modoInicial = "real",
  tipoInicial = "gasto",
  // Categorías existentes, para sugerir colores que todavía no se usan.
  // Si no se pasan, se cargan aquí.
  categoriasExistentes = null,
  onGuardado,
}) {
  const edicion = Boolean(categoria);
  let existentes = categoriasExistentes;

  const error = el("p", { class: "error", role: "alert" });
  const nombre = el("input", {
    id: "cat-nombre",
    required: "true",
    placeholder: "Ej. Alimentación",
    value: categoria?.nombre || "",
  });
  const tipo = el("select", { id: "cat-tipo" }, [
    el("option", { value: "gasto", text: "Gasto" }),
    el("option", { value: "ingreso", text: "Ingreso" }),
  ]);
  tipo.value = categoria?.tipo || tipoInicial;
  const modo = el("select", { id: "cat-modo" }, [
    el("option", { value: "real", text: "Real" }),
    el("option", { value: "estimado", text: "Estimado" }),
  ]);
  modo.value = categoria?.modo || modoInicial;

  const selectorColor = crearSelectorColor({ inicial: categoria?.color, elegido: edicion });
  const selectorIcono = crearSelectorIcono({
    icono: categoria?.icono || (categoria?.emoji ? "" : ICONOS_POPULARES[0].icono),
    emoji: categoria?.emoji || "",
    populares: ICONOS_POPULARES,
  });
  // Sugiere colores que ninguna categoría del mismo modo y tipo usa todavía.
  function pintarSugeridos() {
    if (!existentes) return;
    selectorColor.sugerir(
      existentes
        .filter((c) => c.modo === modo.value && c.tipo === tipo.value && (!categoria || c.id !== categoria.id))
        .map((c) => c.color)
    );
  }

  // El botón de guardar vive en el pie del modal (fuera del <form> en el
  // DOM); `form=` lo mantiene asociado para que el clic dispare el submit.
  const btnGuardar = el(
    "button",
    { type: "submit", form: "form-categoria", class: "boton--primario" },
    edicion ? ["Guardar"] : [mas(), el("span", { text: "Crear categoría" })]
  );
  const btnCancelar = el("button", { type: "button", text: "Cancelar", onClick: () => cerrar() });

  const form = el(
    "form",
    {
      id: "form-categoria",
      class: "cat-form-wrap",
      onSubmit: async (ev) => {
        ev.preventDefault();
        error.textContent = "";
        if (!nombre.value.trim()) {
          error.textContent = "El nombre es obligatorio.";
          return;
        }
        btnGuardar.disabled = true;
        const datos = {
          nombre: nombre.value.trim(),
          tipo: tipo.value,
          modo: modo.value,
          color: selectorColor.valor(),
          ...selectorIcono.valor(),
        };
        try {
          const guardada = edicion
            ? await actualizarCategoria(categoria.id, datos)
            : await crearCategoria({ ...datos, orden: categoria?.orden ?? 0 });
          cerrar();
          onGuardado?.(guardada);
        } catch (e) {
          error.textContent = "No se pudo guardar la categoría.";
          btnGuardar.disabled = false;
        }
      },
    },
    [
      el("div", { class: "cat-form" }, [
        campoBloque(
          campoCab(notaIcono, "Nombre", { forId: "cat-nombre" }),
          nombre,
          "Elige un nombre claro para identificar la categoría."
        ),
        el("div", { class: "cat-form-fila" }, [
          campoBloque(
            campoCab(circuloFlechaAbajo, "Tipo", {
              forId: "cat-tipo",
              claseIcono: "mov-seccion-icono--rojo",
            }),
            tipo,
            "¿Es un ingreso o un gasto?"
          ),
          campoBloque(
            campoCab(billeteraIcono, "Modo", { forId: "cat-modo" }),
            modo,
            "Define el modo de la categoría."
          ),
        ]),
        selectorColor.nodo,
        selectorIcono.nodo,
      ]),
      error,
    ]
  );

  const { cerrar } = montarModal({
    titulo: edicion ? "Editar categoría" : "Nueva categoría",
    subtitulo: edicion
      ? "Ajustá los datos de esta categoría."
      : "Crea una categoría para organizar tus movimientos.",
    icono: etiquetaIcono,
    contenido: form,
    acciones: [btnCancelar, btnGuardar],
    claseExtra: "modal-panel--ancho modal-panel--lateral",
    claseOverlay: "modal-overlay--lateral",
  });

  // Las sugerencias dependen del tipo y modo elegidos.
  tipo.addEventListener("change", pintarSugeridos);
  modo.addEventListener("change", pintarSugeridos);
  if (existentes) {
    pintarSugeridos();
  } else {
    listarCategorias()
      .then((lista) => {
        existentes = lista;
        pintarSugeridos();
      })
      .catch(() => {
        /* sin sugerencias: queda la paleta fija */
      });
  }
}
