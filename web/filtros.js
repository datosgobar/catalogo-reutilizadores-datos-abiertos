// Filtros por faceta, compartidos por el catálogo (app.js) y la red (red.js).
// Los filtros son { campo: Set(valores) } y viajan en la URL con los mismos
// nombres en las dos páginas, así "Ver como red" conserva lo elegido.

const FACETAS = ["tipo_organizacion", "organizacion", "tipo_desarrollo", "tecnologias", "etiquetas"];
const valoresFaceta = (item, campo) => [item[campo] ?? []].flat();

// Cada valor va en su propio parámetro (?organizacion=A&organizacion=B) porque los nombres
// de organización pueden llevar comas. En las demás facetas no hay comas: ahí se siguen
// aceptando los enlaces viejos, que juntaban los valores (?tipo_desarrollo=mapa,tablero).
function leerFiltros(params) {
  const filtros = {};
  for (const campo of FACETAS) {
    const valores = params.getAll(campo).flatMap((v) => (campo === "organizacion" ? v : v.split(","))).filter(Boolean);
    if (valores.length) filtros[campo] = new Set(valores);
  }
  return filtros;
}

function escribirFiltros(params, filtros) {
  for (const [campo, valores] of Object.entries(filtros)) for (const v of valores) params.append(campo, v);
  return params;
}

function pasaFiltros(item, filtros) {
  return Object.entries(filtros).every(([campo, valores]) => !valores.size || valoresFaceta(item, campo).some((v) => valores.has(v)));
}

// Un <details> por faceta con los valores de `visibles` y cuántos hay de cada uno.
// Al volver a dibujar se conservan las facetas abiertas y el foco del teclado.
function renderFiltros(contenedor, visibles, filtros) {
  const primeraVez = !contenedor.children.length;
  const abiertas = new Set([...contenedor.querySelectorAll("details[open]")].map((d) => d.dataset.campo));
  const foco = contenedor.contains(document.activeElement) ? document.activeElement : null;
  contenedor.innerHTML = FACETAS.map((campo) => {
    const conteo = new Map();
    for (const item of visibles) for (const v of valoresFaceta(item, campo)) conteo.set(v, (conteo.get(v) ?? 0) + 1);
    const activos = filtros[campo] ?? new Set();
    for (const v of activos) if (!conteo.has(v)) conteo.set(v, 0);
    if (!conteo.size) return "";
    const opciones = [...conteo].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"));
    return `<details data-campo="${campo}" ${(primeraVez ? activos.size : abiertas.has(campo)) ? "open" : ""}><summary>${esc(t("faceta." + campo))}</summary><div>
      ${opciones.map(([v, n]) => `<label><input type="checkbox" data-campo="${campo}" value="${esc(v)}" ${activos.has(v) ? "checked" : ""}> <span>${esc(etiqueta(campo, v))}</span> <small>${n}</small></label>`).join("")}
    </div></details>`;
  }).join("");
  if (foco?.dataset.campo) {
    [...contenedor.querySelectorAll("input")].find((i) => i.dataset.campo === foco.dataset.campo && i.value === foco.value)?.focus({ preventScroll: true });
  }
}

// Marca o desmarca el valor del checkbox que cambió.
function alternarFiltro(filtros, input) {
  const s = (filtros[input.dataset.campo] ??= new Set());
  s.has(input.value) ? s.delete(input.value) : s.add(input.value);
}
