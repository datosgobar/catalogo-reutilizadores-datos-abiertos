import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const web = new URL("../web/", import.meta.url);
const ctx = vm.createContext({ URLSearchParams });
vm.runInContext(readFileSync(new URL("filtros.js", web), "utf8"), ctx);

const leer = (qs) => Object.fromEntries(Object.entries(ctx.leerFiltros(new URLSearchParams(qs))).map(([c, v]) => [c, [...v]]));

test("los filtros sobreviven a la URL aunque la organización tenga comas", () => {
  const filtros = { organizacion: ["Economía - Agricultura, Ganadería y Pesca", "Salud"], tipo_desarrollo: ["mapa", "tablero"] };
  const qs = ctx.escribirFiltros(new URLSearchParams(), Object.fromEntries(Object.entries(filtros).map(([c, v]) => [c, new Set(v)]))).toString();
  assert.deepEqual(leer(qs), filtros);
});

test("los enlaces viejos siguen andando", () => {
  assert.deepEqual(leer("tipo_desarrollo=mapa,tablero"), { tipo_desarrollo: ["mapa", "tablero"] });
  assert.deepEqual(leer("organizacion=Economía - Agricultura, Ganadería y Pesca"), { organizacion: ["Economía - Agricultura, Ganadería y Pesca"] });
});
