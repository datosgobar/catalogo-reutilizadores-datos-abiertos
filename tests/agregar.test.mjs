import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const raiz = new URL("../", import.meta.url);
const leer = (ruta) => readFileSync(new URL(ruta, raiz), "utf8");
// agregar.js se inicia solo: el DOM es de utilería y el fetch nunca responde.
const nodo = { checkValidity: () => true, querySelector: () => null };
const ctx = vm.createContext({ document: { getElementById: () => nodo, querySelectorAll: () => [] }, fetch: () => new Promise(() => {}) });
vm.runInContext(leer("web/textos.js"), ctx);
vm.runInContext(leer("web/agregar.js"), ctx);
vm.runInContext(`schema = ${leer("schemas/item.schema.json")}`, ctx);

const ficha = (cambios) => ({
  id: "prueba", nombre: "Prueba", organizacion: "Equipo", tipo_organizacion: "ong",
  descripcion: "Una descripción suficientemente larga.", tipo_desarrollo: ["web"],
  datos_utilizados: [{ nombre: "Georef", tipo: "api", url: "" }],
  enlaces: [{ url: "https://ejemplo.ar", tipo: "sitio_web" }],
  contactos: [{ tipo: "email", valor: "a@ejemplo.ar" }], tecnologias: [], etiquetas: [], ...cambios,
});

test("lo que YAML leería como número o booleano va entre comillas", () => {
  const yaml = ctx.aYaml(ficha({ id: "123", nombre: "2024", organizacion: "no", tecnologias: ["python", "null"] }));
  for (const linea of ['id: "123"', 'nombre: "2024"', 'organizacion: "no"', "  - python", '  - "null"']) assert.ok(yaml.split("\n").includes(linea), linea);
});

test("una URL larga en la descripción no se corta", () => {
  const url = "https://ejemplo.gob.ar/" + "x".repeat(90);
  const descripcion = `Mirá ${url} para ver el detalle de cada una de las series publicadas y de sus fuentes de datos.`;
  const [, bloque] = ctx.aYaml(ficha({ descripcion })).match(/descripcion: >-\n((?: {2}.*\n)+)/);
  assert.equal(bloque.trim().split(/\n\s*/).join(" "), descripcion);
});

test("rechaza lo mismo que el schema", () => {
  const errores = (cambios) => ctx.validar(ficha(cambios)).length;
  assert.equal(errores({}), 0);
  assert.equal(errores({ tecnologias: ["node.js", "power-bi"] }), 0);
  for (const cambios of [{ tecnologias: ["power_bi"] }, { etiquetas: ["a.b"] }, { id: "ab" }, { nombre: "" }]) assert.equal(errores(cambios), 1, JSON.stringify(cambios));
});

test("los valores repetidos se cargan una sola vez y el identificador no pasa de 80", () => {
  assert.deepEqual([...vm.runInContext('separar("r, python, r")', ctx)], ["r", "python"]);
  assert.match(vm.runInContext(`slug("${"palabra ".repeat(15)}")`, ctx), /^[a-z0-9-]{3,79}[a-z0-9]$/);
});
