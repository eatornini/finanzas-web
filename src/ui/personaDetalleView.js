// Detalle de una persona: se abre desde "Gastos por persona" (Resumen) y
// muestra en qué categorías gastó y sus movimientos del período.
import { el, limpiar } from "./dom.js";
import { listarMovimientos } from "../data/movimientos.js";
import { listarCategorias } from "../data/categorias.js";
import { fila } from "./movimientosView.js";
import { tarjetaMetrica } from "./categoriaDetalleView.js";
import { seccionGastosCategoria, tarjetaHead } from "./resumenView.js";
import { avatarPersona } from "./avatarPersona.js";
import { filtrarParaCalculos, calcularTotales } from "../logic/totales.js";
import { agruparPorFecha } from "../logic/agrupacionMovimientos.js";
import { clavePersona } from "../logic/personas.js";
import { etiquetaDia, etiquetaPeriodo } from "../logic/periodos.js";
import { formatoCLP } from "../logic/dinero.js";
import { prefs } from "../prefs.js";
import { flechaIzq, dolarCirculoIcono, intercambioIcono } from "./iconos.js";

export async function montarPersonaDetalle(contenedor, { rango, tipo, fechaRef, modo, persona, volver }) {
  limpiar(contenedor);
  const raiz = el("div", { class: "resumen-vista persona-detalle" });
  const error = el("p", { class: "error", role: "alert" });
  contenedor.append(raiz);

  let todos = [];
  let categorias = [];

  const btnVolver = el("button", { type: "button", class: "enlace-ver catdet-volver", onClick: () => volver() }, [
    flechaIzq(),
    el("span", { text: "Volver a Resumen" }),
  ]);

  async function cargar() {
    error.textContent = "";
    try {
      [todos, categorias] = await Promise.all([listarMovimientos({ ...rango, modo }), listarCategorias()]);
      pintar();
    } catch {
      limpiar(raiz);
      error.textContent = "No se pudo cargar el detalle. ";
      error.append(el("button", { text: "Reintentar", onClick: cargar }));
      raiz.append(btnVolver, error);
    }
  }

  function pintar() {
    limpiar(raiz);
    const enPeriodo = etiquetaPeriodo(fechaRef, tipo);
    const paraTotales = filtrarParaCalculos(todos, { modo, incluirInactivos: prefs.get("incluirInactivos") });
    const suyos = paraTotales.filter((m) => m.tipo === "gasto" && clavePersona(m) === persona.clave);
    const total = calcularTotales(suyos).gastos;
    const totalPeriodo = calcularTotales(paraTotales).gastos;
    const pct = totalPeriodo > 0 ? Math.round((total / totalPeriodo) * 100) : 0;

    raiz.append(
      btnVolver,
      el("header", { class: "vista-titulo" }, [
        avatarPersona(persona, "vista-titulo-icono"),
        el("div", { class: "vista-titulo-cuerpo" }, [
          el("h2", { class: "vista-titulo-txt", text: persona.nombre }),
          el("p", { class: "vista-titulo-sub", text: `Gastos de ${enPeriodo}` }),
        ]),
      ]),
      error
    );

    if (!suyos.length) {
      raiz.append(
        el("section", { class: "panel-tarjeta" }, [
          el("p", { class: "vacio", text: "Sin gastos de esta persona en este período." }),
        ])
      );
      return;
    }

    const grupos = agruparPorFecha(suyos).map((grupo) =>
      el("section", { class: "panel-tarjeta lista-grupo" }, [
        el("div", { class: "lista-grupo-titulo" }, [
          el("span", { class: "lista-grupo-etiqueta", text: etiquetaDia(grupo.clave) }),
          el("span", { class: "linea-boleta", "aria-hidden": "true" }),
          el("span", {
            class: "lista-grupo-total",
            text: `− ${formatoCLP(calcularTotales(grupo.movimientos).gastos)}`,
          }),
        ]),
        el(
          "div",
          { class: "lista-grupo-filas" },
          grupo.movimientos.map((m) => fila(m, cargar, error, modo, async () => categorias))
        ),
      ])
    );

    raiz.append(
      el("div", { class: "resumen-metricas" }, [
        tarjetaMetrica(
          dolarCirculoIcono,
          "gasto",
          "Total gastado",
          prefs.get("ocultarTotal") ? "*****" : formatoCLP(total),
          `${pct}% de los gastos del período`
        ),
        tarjetaMetrica(
          intercambioIcono,
          "balance",
          "Movimientos",
          String(suyos.length),
          suyos.length === 1 ? "gasto" : "gastos"
        ),
      ]),
      seccionGastosCategoria(suyos, enPeriodo, null, null, `En qué se gastó en ${enPeriodo}.`),
      el("div", { class: "catdet-movimientos" }, [
        tarjetaHead(intercambioIcono, "Movimientos", `Gastos de ${enPeriodo}.`),
        el("div", { class: "lista lista-grupos" }, grupos),
      ])
    );
  }

  await cargar();
  return { repintar: pintar };
}
