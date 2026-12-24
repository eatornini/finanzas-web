// Cómo se dibuja una persona: su icono si eligió uno; si no, su inicial.
import { el } from "./dom.js";
import { spanIconoConCarga } from "./iconoCategoria.js";

const inicial = (persona) => [...persona.nombre][0].toUpperCase();

// Círculo grande (tarjetas, Resumen): tinte suave de su color.
export function avatarPersona(persona, clase) {
  const nodo = el("span", { class: `${clase} persona-avatar`, "aria-hidden": "true" }, [
    persona.icono ? spanIconoConCarga(persona.icono, () => inicial(persona)) : inicial(persona),
  ]);
  nodo.style.color = persona.color;
  nodo.style.background = `color-mix(in srgb, ${persona.color} 16%, transparent)`;
  return nodo;
}

// Marca chica (lista y botones del formulario): su icono, o un punto.
export function marcaPersona(persona) {
  if (!persona.icono) {
    const punto = el("span", { class: "persona-punto", "aria-hidden": "true" });
    punto.style.background = persona.color;
    return punto;
  }
  const marca = el("span", { class: "persona-marca", "aria-hidden": "true" }, [
    spanIconoConCarga(persona.icono, () => inicial(persona)),
  ]);
  marca.style.color = persona.color;
  return marca;
}
