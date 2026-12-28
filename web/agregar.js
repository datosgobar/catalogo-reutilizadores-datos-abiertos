// Formulario → YAML. Los valores permitidos se leen de data/schema.json (copia del
// schema hecha por scripts/catalogo.py), así el formulario nunca se desfasa del validador.

const $ = (id) => document.getElementById(id);
const form = $("form");
// Campos sueltos (no los de las filas repetibles, que reusan nombres como "nombre").
const campo = (n) => form.querySelector(`.campos [name="${n}"]`);

// --- YAML ------------------------------------------------------------------
// Serializador a mano para esta estructura fija, sin depender de una librería YAML.
// Sin comillas solo lo que YAML lee como texto: "2024" sería un número y "no", un booleano.
const simple = (s) => /^[a-z][a-z0-9]*([-._][a-z0-9]+)*$/.test(s) && !/^(y|n|yes|no|true|false|on|off|null)$/.test(s);
const escalar = (s) => (simple(s) ? s : JSON.stringify(s)); // JSON string == YAML double-quoted
// Líneas de hasta 78 caracteres; una palabra más larga (una URL) va entera en su línea.
const bloque = (s) => ">-\n" + s.replace(/\s+/g, " ").trim().match(/.{1,78}(\s|$)|\S+/g).map((l) => "  " + l.trim()).join("\n");

function aYaml(f) {
  const obj = (o) => Object.entries(o).filter(([, v]) => v).map(([k, v], i) => `${i ? "    " : "  - "}${k}: ${escalar(v)}`).join("\n");
  const partes = [
    `id: ${escalar(f.id)}`,
    `nombre: ${escalar(f.nombre)}`,
    `organizacion: ${escalar(f.organizacion)}`,
    `tipo_organizacion: ${f.tipo_organizacion}`,
    ``,
    `descripcion: ${bloque(f.descripcion)}`,
    ``,
    `tipo_desarrollo:\n${f.tipo_desarrollo.map((t) => `  - ${t}`).join("\n")}`,
    ``,
    `datos_utilizados:\n${f.datos_utilizados.map(obj).join("\n")}`,
    ``,
    `enlaces:\n${f.enlaces.map(obj).join("\n")}`,
    ``,
    `contactos:\n${f.contactos.map(obj).join("\n")}`,
  ];
  if (f.tecnologias.length) partes.push(``, `tecnologias:\n${f.tecnologias.map((t) => `  - ${escalar(t)}`).join("\n")}`);
  if (f.etiquetas.length) partes.push(``, `etiquetas:\n${f.etiquetas.map((t) => `  - ${escalar(t)}`).join("\n")}`);
  return partes.join("\n") + "\n";
}

// --- formulario ------------------------------------------------------------
const slug = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-/, "").slice(0, 80).replace(/-$/, "");
const separar = (s) => [...new Set(s.split(",").map((t) => t.trim()).filter(Boolean))];

function llenarVocabularios(raiz, defs) {
  for (const el of raiz.querySelectorAll("[data-vocab]")) {
    const campo = el.dataset.vocab;
    const valores = defs[campo].enum;
    if (el.dataset.como === "checkbox") {
      el.innerHTML = valores.map((v) => `<label><input type="checkbox" name="tipo_desarrollo" value="${v}">${esc(etiqueta(campo, v))}</label>`).join("");
    } else {
      el.innerHTML = `<option value="">${esc(t("form.elegir"))}</option>` + valores.map((v) => `<option value="${v}">${esc(etiqueta(campo, v))}</option>`).join("");
    }
  }
}

function agregarFila(fieldset, defs) {
  const fila = fieldset.querySelector("template").content.cloneNode(true);
  aplicarTextos(fila);
  llenarVocabularios(fila, defs);
  fieldset.querySelector(".agregar").before(fila);
}

function leerFilas(fieldset) {
  return [...fieldset.querySelectorAll(".fila")].map((fila) =>
    Object.fromEntries([...fila.querySelectorAll("[name]")].map((el) => [el.name, el.value.trim()]))
  );
}

function leerFormulario() {
  const v = (n) => campo(n).value.trim();
  return {
    id: v("id"), nombre: v("nombre"), organizacion: v("organizacion"), tipo_organizacion: v("tipo_organizacion"),
    descripcion: v("descripcion"),
    tipo_desarrollo: [...form.querySelectorAll("input[name=tipo_desarrollo]:checked")].map((c) => c.value),
    datos_utilizados: leerFilas($("datos_utilizados")),
    enlaces: leerFilas($("enlaces")),
    contactos: leerFilas($("contactos")),
    tecnologias: separar(v("tecnologias")),
    etiquetas: separar(v("etiquetas")),
  };
}

// --- verificación ----------------------------------------------------------
// Cada campo dice qué le falta, con los mismos límites que el schema (los atributos del HTML
// y los patrones de schema.json). La validación definitiva la hace el schema en CI.
let schema;

// Acepta la dirección como venga y la deja como la pide el schema: "www.ejemplo.gob.ar" →
// "https://www.ejemplo.gob.ar". También arregla "http:/", comillas o comas pegadas al copiar,
// y codifica espacios, tildes y eñes.
function normalizarUrl(s) {
  s = s.trim().replace(/^[<("'“«]+|[>"'”»,;]+$/g, "").trim()
    .replace(/^(https?):\/*/i, (_, p) => p.toLowerCase() + "://").replace(/^\/\//, "https://");
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s) && /[^.\s]\.[^.\s]/.test(s) && !/^[^/]*@/.test(s)) s = "https://" + s;
  else if (/^[^/:\s]+\.[^/:\s]+:\d+(\/|$)/.test(s)) s = "https://" + s; // dominio con puerto
  if (!/^https?:\/\//.test(s) || !/[^\w\-.~:/?#@!$&'()*+,;=%]/.test(s)) return s;
  try { return new URL(s).href.replace(/[|^`{}"<>\\[\]]/g, encodeURIComponent); } catch { return s; }
}
const esUrl = (s) => { try { return /^https?:$/.test(new URL(s).protocol) && !/\s/.test(s); } catch { return false; } };
const esCorreo = (s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);

// "Power BI, Análisis" → "power-bi, analisis".
const normalizarLista = (s) => separar(s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\S\n]*,\s*/g, ",").trim().replace(/[\s_]+/g, "-")).join(", ");

const esContacto = (el) => el.name === "valor";
const esLista = (el) => el.name === "tecnologias" || el.name === "etiquetas";
const tipoContacto = (el) => el.closest(".fila").querySelector("[name=tipo]").value;

// El contacto puede ser un correo, una dirección web o un usuario de GitHub.
function normalizarContacto(s, tipo) {
  s = s.trim().replace(/^mailto:/i, "");
  if (tipo === "github" && /^@?[a-z\d-]+$/i.test(s)) return "https://github.com/" + s.replace("@", "");
  return s.includes("@") ? s : normalizarUrl(s);
}

function normalizarCampo(el) {
  let v = el.value.trim();
  if (el.name === "url") v = normalizarUrl(v);
  if (esContacto(el)) {
    v = normalizarContacto(v, tipoContacto(el));
    if (esCorreo(v)) el.closest(".fila").querySelector("[name=tipo]").value = "email"; // no hace falta que lo elijan
  }
  if (esLista(el)) v = normalizarLista(v);
  if (v !== el.value) el.value = v;
}

// Qué le falta a un campo, o "" si está bien. `tipo` es el tipo elegido en la fila de contacto.
function problema(el, tipo = "") {
  const v = el.value.trim();
  if (!v) return el.required ? t(el.tagName === "SELECT" ? "error.elegir" : "error.vacio") : "";
  if (el.minLength > 0 && v.length < el.minLength) return t("error.corto", { min: el.minLength, n: v.length });
  if (el.maxLength > 0 && v.length > el.maxLength) return t("error.largo", { max: el.maxLength, n: v.length });
  if (el.name === "url" && !esUrl(v)) return t("error.url");
  if (esContacto(el) && tipo === "email" && !esCorreo(v)) return t("error.correo");
  if (esContacto(el) && tipo && tipo !== "email" && !esUrl(v)) return t("error.url");
  if (el.name === "id" && !new RegExp(schema.properties.id.pattern).test(v)) return t("error.id");
  if (esLista(el)) {
    const malos = separar(v).filter((x) => !new RegExp(schema.properties[el.name].items.pattern).test(x));
    if (malos.length) return t("error.formato", { valor: malos.join(", ") });
  }
  return "";
}

// Escribe (o saca) el mensaje debajo del campo.
function mostrar(caja, mensaje) {
  let aviso = caja.querySelector(".campo__error");
  if (!aviso && mensaje) caja.append(aviso = Object.assign(document.createElement("small"), { className: "campo__error" }));
  if (aviso) { aviso.textContent = mensaje; aviso.hidden = !mensaje; }
}

function revisarCampo(el) {
  const mensaje = problema(el, esContacto(el) ? tipoContacto(el) : "");
  el.setCustomValidity(mensaje); // marca el borde (:invalid)
  el.setAttribute("aria-invalid", !!mensaje);
  mostrar(el.closest(".campo"), mensaje);
  return mensaje;
}

const camposDeTexto = () => [...form.querySelectorAll("input[name]:not([type=checkbox]), select[name], textarea[name]")];
const opciones = form.querySelector(".opciones");
const revisarOpciones = () => {
  const mensaje = opciones.querySelector(":checked") ? "" : t("error.tipo_desarrollo");
  mostrar(opciones.closest(".campo"), mensaje);
  return mensaje;
};

// Nombre del campo para el resumen: "Enlace 2 · URL".
function rotulo(el) {
  const nombre = el.closest(".campo").querySelector("[data-t]").textContent;
  const fila = el.closest(".fila");
  return fila ? `${fila.dataset.rotulo} ${[...fila.parentElement.querySelectorAll(".fila")].indexOf(fila) + 1} · ${nombre}` : nombre;
}

// Revisa todo el formulario: devuelve los errores para el resumen y el primer campo a corregir.
function revisar() {
  const errores = [];
  let primero;
  const anotar = (texto, el) => { errores.push(texto); primero ??= el; };
  for (const el of [...camposDeTexto(), opciones].sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1))) {
    if (el !== opciones) normalizarCampo(el);
    const mensaje = el === opciones ? revisarOpciones() : revisarCampo(el);
    if (mensaje) anotar(`${rotulo(el)}: ${mensaje}`, el === opciones ? el.querySelector("input") : el);
  }
  for (const [id, clave] of [["datos_utilizados", "error.fuente"], ["enlaces", "error.enlace"], ["contactos", "error.contacto"]]) {
    if (!$(id).querySelector(".fila")) anotar(t(clave), $(id).querySelector(".agregar"));
  }
  return { errores, primero };
}

async function iniciar() {
  aplicarTextos();
  schema = await (await fetch("data/schema.json")).json();
  const defs = schema.$defs;
  llenarVocabularios(form, defs);
  for (const id of ["datos_utilizados", "enlaces", "contactos"]) {
    agregarFila($(id), defs);
    $(id).querySelector(".agregar").addEventListener("click", () => agregarFila($(id), defs));
  }
  form.addEventListener("click", (ev) => {
    if (ev.target.classList.contains("quitar")) ev.target.closest(".fila").remove();
  });
  campo("nombre").addEventListener("input", () => {
    if (!campo("id").dataset.manual) campo("id").value = slug(campo("nombre").value);
  });
  campo("id").addEventListener("input", () => (campo("id").dataset.manual = "1"));

  // Al salir de un campo se corrige lo obvio y se avisa si quedó mal; al escribir, se saca el aviso ya resuelto.
  form.addEventListener("change", (ev) => {
    const el = ev.target;
    if (el.type === "checkbox") return void (form.classList.contains("validado") && revisarOpciones());
    normalizarCampo(el);
    if (el.value || el.hasAttribute("aria-invalid")) revisarCampo(el);
    const valor = el.name === "tipo" && el.closest(".fila").querySelector("[name=valor]");
    if (valor?.value) { normalizarCampo(valor); revisarCampo(valor); }
    // Si el contacto era un correo, el tipo se eligió solo: se saca su aviso.
    if (esContacto(el) && tipoContacto(el)) revisarCampo(el.closest(".fila").querySelector("[name=tipo]"));
    if (el === campo("nombre") && campo("id").hasAttribute("aria-invalid")) revisarCampo(campo("id"));
  });
  form.addEventListener("input", (ev) => { if (ev.target.getAttribute("aria-invalid") === "true") revisarCampo(ev.target); });

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const { errores, primero } = revisar();
    form.classList.add("validado");
    $("errores").hidden = !errores.length;
    $("errores").innerHTML = `<strong>${esc(errores.length === 1 ? t("error.titulo_uno") : t("error.titulo_varios", { n: errores.length }))}</strong><ul>${errores.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>`;
    $("resultado").hidden = !!errores.length;
    if (errores.length) return primero.focus();

    const f = leerFormulario();
    const yaml = aYaml(f);
    const archivo = `items/${f.id}.yml`;
    $("resultado-texto").innerHTML = th("resultado.texto", { archivo }).replace(esc(archivo), `<code>${esc(archivo)}</code>`);
    $("yaml").textContent = yaml;
    $("pr").href = `${CONFIG.repo}/new/${CONFIG.rama}?filename=${encodeURIComponent(archivo)}&value=${encodeURIComponent(yaml)}`;
    if (CONFIG.correo) {
      $("mail").hidden = false;
      $("mail").href = `mailto:${CONFIG.correo}?subject=${encodeURIComponent(t("correo.asunto", { nombre: f.nombre }))}&body=${encodeURIComponent(`${t("correo.cuerpo")}\n\n${t("correo.archivo")}: ${archivo}\n\n${yaml}`)}`;
    }
    $("resultado").scrollIntoView({ behavior: "smooth" });
  });

  $("copiar").addEventListener("click", async () => {
    await navigator.clipboard.writeText($("yaml").textContent);
    $("copiar").textContent = t("resultado.copiado");
  });
}

iniciar();
