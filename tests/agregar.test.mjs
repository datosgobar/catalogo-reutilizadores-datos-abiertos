import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const raiz = new URL("../", import.meta.url);
const leer = (ruta) => readFileSync(new URL(ruta, raiz), "utf8");
// agregar.js se inicia solo: el DOM es de utilería y el fetch nunca responde.
const nodo = { querySelector: () => null };
const ctx = vm.createContext({ URL, document: { getElementById: () => nodo, querySelectorAll: () => [] }, fetch: () => new Promise(() => {}) });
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

const problema = (el, tipo) => ctx.problema({ tagName: "INPUT", required: true, minLength: -1, maxLength: -1, ...el }, tipo);

test("completa y codifica las direcciones web", () => {
  for (const [antes, despues] of [
    ["www.ejemplo.gob.ar", "https://www.ejemplo.gob.ar"],
    ["ejemplo.gob.ar/datos?a=1", "https://ejemplo.gob.ar/datos?a=1"],
    [" HTTPS://ejemplo.gob.ar ", "https://ejemplo.gob.ar"],
    ["https://ejemplo.gob.ar/página con espacios", "https://ejemplo.gob.ar/p%C3%A1gina%20con%20espacios"],
    ["http://ejemplo.gob.ar/a%20b#c", "http://ejemplo.gob.ar/a%20b#c"],
    ["http:/ejemplo.gob.ar", "http://ejemplo.gob.ar"],
    ["//ejemplo.gob.ar/x", "https://ejemplo.gob.ar/x"],
    ["«https://ejemplo.gob.ar/x»,", "https://ejemplo.gob.ar/x"],
    ["ejemplo.gob.ar:8080/x", "https://ejemplo.gob.ar:8080/x"],
    ["ejemplo.gob.ar/mapa?f={a|b}", "https://ejemplo.gob.ar/mapa?f=%7Ba%7Cb%7D"],
    ["https://localhost", "https://localhost"],
    ["año.ar/ñandú", "https://xn--ao-zja.ar/%C3%B1and%C3%BA"],
  ]) {
    assert.equal(ctx.normalizarUrl(antes), despues);
    assert.equal(problema({ name: "url", value: despues }), "");
  }
  for (const value of ["hola", "ftp://ejemplo.gob.ar", "https://"]) assert.match(problema({ name: "url", value: ctx.normalizarUrl(value) }), /dirección web/, value);
});

test("cada campo dice qué le falta", () => {
  assert.match(problema({ name: "nombre", value: "A", minLength: 2 }), /al menos 2 caracteres \(van 1\)/);
  assert.match(problema({ name: "nombre", value: "   " }), /completá/);
  assert.match(problema({ name: "tipo", value: "", tagName: "SELECT" }), /elegí/);
  assert.equal(problema({ name: "url", value: "", required: false }), "");
  assert.match(problema({ name: "valor", value: "a@b" }, "email"), /correo válido/);
  assert.match(problema({ name: "id", value: "Con Espacios" }), /minúsculas/);
});

test("la descripción no tiene un largo mínimo", () => {
  assert.equal(vm.runInContext("schema.properties.descripcion.minLength", ctx), 1);
  assert.doesNotMatch(leer("web/agregar.html").match(/<textarea name="descripcion"[^>]*>/)[0], /minlength/);
});

test("el contacto acepta correos, direcciones y usuarios de GitHub", () => {
  assert.equal(ctx.normalizarContacto("mailto:a@ejemplo.ar", ""), "a@ejemplo.ar");
  assert.equal(ctx.normalizarContacto("@datosgobar", "github"), "https://github.com/datosgobar");
  assert.equal(ctx.normalizarContacto("www.ejemplo.ar", "sitio_web"), "https://www.ejemplo.ar");
});

test("tecnologías y etiquetas se acomodan solas", () => {
  const lista = vm.runInContext('normalizarLista("Power BI, node.js, Análisis_de datos,, power_bi")', ctx);
  assert.equal(lista, "power-bi, node.js, analisis-de-datos");
  assert.equal(problema({ name: "tecnologias", value: lista }), "");
  assert.match(problema({ name: "tecnologias", value: "python, c++" }), /«c\+\+»/);
});

test("los valores repetidos se cargan una sola vez y el identificador no pasa de 80", () => {
  assert.deepEqual([...vm.runInContext('separar("r, python, r")', ctx)], ["r", "python"]);
  assert.match(vm.runInContext(`slug("${"palabra ".repeat(15)}")`, ctx), /^[a-z0-9-]{3,79}[a-z0-9]$/);
});
