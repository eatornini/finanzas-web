import { describe, it, expect } from "vitest";
import {
  YO,
  agruparGastosPorPersona,
  errorNombrePersona,
} from "../src/logic/personas.js";

const gasto = (monto, persona_id = null, persona = null) => ({ tipo: "gasto", monto, persona_id, persona });

describe("agruparGastosPorPersona", () => {
  it("deja a nombre de Yo los gastos sin persona, ordena por total e ignora ingresos", () => {
    const ana = { nombre: "Ana", color: "#e5484d" };
    const grupos = agruparGastosPorPersona([
      gasto(1000),
      gasto("2500", "a", ana),
      gasto(500, "a", ana),
      { tipo: "ingreso", monto: 90000 },
      { tipo: "gasto", monto: 200 },
    ]);
    expect(grupos.map((g) => [g.clave, g.nombre, g.total, g.cantidad])).toEqual([
      ["a", "Ana", 3000, 2],
      [YO, "Yo", 1200, 2],
    ]);
  });

  it("usa la apariencia elegida para Yo y el icono de cada persona", () => {
    const grupos = agruparGastosPorPersona(
      [gasto(10), gasto(5, "a", { nombre: "Ana", color: "#e5484d", icono: "woman" })],
      { nombre: "Yo", color: "#0090ff", icono: "person" }
    );
    expect(grupos.map((g) => [g.color, g.icono])).toEqual([
      ["#0090ff", "person"],
      ["#e5484d", "woman"],
    ]);
  });
});

describe("errorNombrePersona", () => {
  const existentes = [{ nombre: "Ana" }, { nombre: "Luis", archivada: true }];
  it("rechaza vacío, Yo y repetidos sin distinguir mayúsculas ni espacios", () => {
    expect(errorNombrePersona("  ")).toBeTruthy();
    expect(errorNombrePersona("yo")).toBeTruthy();
    expect(errorNombrePersona("  ANA ", existentes)).toMatch(/Ya tienes/);
    expect(errorNombrePersona("luis", existentes)).toMatch(/archivada/);
  });
  it("acepta un nombre nuevo", () => {
    expect(errorNombrePersona("Tomás", existentes)).toBeNull();
  });
});
