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

// Validación propia de lo que HTML5 no cubre, con los largos y formatos del schema.
// La validación definitiva la hace el schema en CI.
let schema;
const cumple = (s, r) => s.length >= (r.minLength ?? 0) && s.length <= (r.maxLength ?? Infinity) && (!r.pattern || new RegExp(r.pattern).test(s));

function validar(f) {
  const errores = [];
  const reglas = schema.properties;
  if (!form.checkValidity()) errores.push(t("error.campos"));
  // HTML5 da por buenos los espacios y no mide el largo del identificador generado.
  else for (const c of ["nombre", "id", "organizacion", "descripcion"]) if (!cumple(f[c], reglas[c])) errores.push(t("error.largo", { campo: t("form." + c) }));
  if (f.datos_utilizados.some((d) => !cumple(d.nombre, reglas.datos_utilizados.items.properties.nombre)) && form.checkValidity()) errores.push(t("error.largo", { campo: t("form.fuente_nombre") }));
  if (!f.tipo_desarrollo.length) errores.push(t("error.tipo_desarrollo"));
  if (!f.datos_utilizados.length) errores.push(t("error.fuente"));
  if (!f.enlaces.length) errores.push(t("error.enlace"));
  if (!f.contactos.length) errores.push(t("error.contacto"));
  for (const c of f.contactos) {
    if (c.tipo === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.valor)) errores.push(t("error.correo", { valor: c.valor }));
    if (c.tipo && c.tipo !== "email" && !/^https?:\/\//.test(c.valor)) errores.push(t("error.url", { valor: c.valor }));
  }
  for (const c of ["tecnologias", "etiquetas"]) for (const v of f[c]) if (!cumple(v, reglas[c].items)) errores.push(t("error.formato", { valor: v }));
  return errores;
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

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const f = leerFormulario();
    const errores = validar(f);
    form.classList.add("validado");
    $("errores").hidden = !errores.length;
    $("errores").innerHTML = `<strong>${esc(errores.length === 1 ? t("error.titulo_uno") : t("error.titulo_varios", { n: errores.length }))}</strong><ul>${errores.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>`;
    $("resultado").hidden = !!errores.length;
    if (errores.length) return;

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
