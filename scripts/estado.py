#!/usr/bin/env python3
"""Revisa si los enlaces de cada ficha siguen funcionando. No modifica ninguna ficha.

Uso:
    python scripts/estado.py                             # muestra el informe
    python scripts/estado.py --historial estado.json     # además compara con la vez anterior
    python scripts/estado.py --json                      # el informe completo en JSON

Cada enlace queda en uno de tres estados:
    funciona   responde y no parece una página de error
    caida      la página o el dominio no existen (404, 410 o sin DNS)
    dudosa     no se puede saber sin mirarla: rechaza programas, está en mantenimiento,
               tarda, da error del servidor, lleva a otro sitio o es un tablero embebido

Con --historial guarda desde cuándo y cuántas revisiones seguidas lleva cada enlace en
su estado. Conviene dar de baja una ficha recién a la segunda revisión caída.
"""
import argparse
import html
import json
import re
import socket
import ssl
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from urllib.parse import quote, urlparse

import yaml

ITEMS = Path(__file__).resolve().parent.parent / "items"
AGENTE = "Mozilla/5.0 (compatible; catalogo-reutilizadores-datos-abiertos)"
ESPERAS = (3, 10)  # segundos entre un intento y el siguiente
# Responden 200 aunque el tablero ya no exista.
EMBEBIDOS = ("app.powerbi.com", "public.tableau.com", "lookerstudio.google.com")
AVISOS = re.compile(r"fuera de servicio|en mantenimiento|mantenimiento del sitio|en construcci[oó]n|"
                    r"p[aá]gina no encontrada|not found|no disponible|dominio en venta|domain for sale", re.I)


def texto(cuerpo: str) -> tuple[str, str]:
    titulo = re.search(r"(?is)<title[^>]*>(.*?)</title>", cuerpo)
    visible = re.sub(r"(?is)<(script|style|noscript|title)\b.*?</\1>|<[^>]+>", " ", cuerpo)
    return tuple(" ".join(html.unescape(t).split()) for t in (titulo[1] if titulo else "", visible))


def sitio(url: str) -> str:
    return (urlparse(url).hostname or "").removeprefix("www.")


def pedir(url: str, contexto=None):
    pedido = urllib.request.Request(quote(url, safe=":/?&=#%+,;@!~*()[]"), headers={"User-Agent": AGENTE})
    with urllib.request.urlopen(pedido, timeout=20, context=contexto) as r:
        return r.url, r.read(500_000).decode("utf-8", "replace")


def revisar_una_vez(url: str) -> tuple[str, str]:
    nota = ""
    try:
        try:
            final, cuerpo = pedir(url)
        except urllib.error.URLError as exc:
            if not isinstance(exc.reason, ssl.SSLCertVerificationError):
                raise
            # Muchos sitios públicos tienen mal el certificado pero funcionan. No se envía ningún dato.
            final, cuerpo = pedir(url, ssl._create_unverified_context())
            nota = "certificado inválido"
    except urllib.error.HTTPError as exc:
        return ("caida" if exc.code in (404, 410) else "dudosa"), f"HTTP {exc.code}"
    except Exception as exc:
        motivo = getattr(exc, "reason", exc)
        if isinstance(motivo, socket.gaierror):
            return "caida", "el dominio no existe"
        return "dudosa", f"no respondió ({type(motivo).__name__})"
    if sitio(url) in EMBEBIDOS:
        return "dudosa", "tablero embebido: hay que mirarlo"
    if sitio(final) != sitio(url):
        return "dudosa", f"lleva a otro sitio: {sitio(final)}"
    titulo, visible = texto(cuerpo)
    # En una página larga esas palabras pueden ser parte del contenido.
    aviso = AVISOS.search(titulo) or (AVISOS.search(visible) if len(visible) < 1500 else None)
    if aviso:
        return "dudosa", f"dice «{aviso[0]}»"
    return "funciona", nota


def revisar(url: str) -> tuple[str, str]:
    for espera in (*ESPERAS, None):
        estado, motivo = revisar_una_vez(url)
        # Solo se reintenta lo que puede ser pasajero.
        if espera is None or not re.search(r"no respondió|dominio|HTTP (429|5)", motivo):
            return estado, motivo
        time.sleep(espera)


def enlaces() -> list[dict]:
    lista = []
    for ruta in sorted(p for p in ITEMS.glob("*.yml") if not p.name.startswith("_")):
        ficha = yaml.safe_load(ruta.read_text(encoding="utf-8"))
        lista += [{"id": ficha["id"], "nombre": ficha["nombre"], "url": e["url"]} for e in ficha["enlaces"]]
    return lista


def comparar(resultados: list[dict], previo: dict, hoy: str) -> None:
    for r in resultados:
        antes = previo.get(r["url"], {})
        sigue = antes.get("estado") == r["estado"]
        r["desde"] = antes["desde"] if sigue else hoy
        # Correrlo dos veces el mismo día cuenta como una sola revisión.
        r["veces"] = antes["veces"] + (antes["ultima"] != hoy) if sigue else 1
        r["ultima"] = hoy
        r["cambio"] = bool(antes) and not sigue


def informe(resultados: list[dict]) -> str:
    fichas = len({r["id"] for r in resultados})
    lineas = [f"{len(resultados)} enlaces de {fichas} fichas"]
    for estado, titulo in (("caida", "Caídas"), ("dudosa", "Dudosas"), ("funciona", "Funcionan")):
        grupo = [r for r in resultados if r["estado"] == estado]
        lineas.append(f"\n{titulo}: {len(grupo)}")
        for r in grupo:
            if estado == "funciona" and not r["motivo"] and not r["cambio"]:
                continue
            lineas.append(f"- {r['nombre']} ({r['id']}): {r['motivo'] or 'volvió a funcionar'}. "
                          f"{r['veces']} revisión(es) seguidas, desde {r['desde']}. {r['url']}")
    return "\n".join(lineas)


def main() -> int:
    p = argparse.ArgumentParser(description="Revisa si los enlaces de cada ficha siguen funcionando.")
    p.add_argument("--historial", type=Path, help="archivo JSON donde guardar el resultado para la próxima vez")
    p.add_argument("--json", action="store_true", help="mostrar el informe completo en JSON")
    args = p.parse_args()

    resultados = enlaces()
    with ThreadPoolExecutor(12) as ex:
        for r, (estado, motivo) in zip(resultados, ex.map(revisar, [r["url"] for r in resultados])):
            r["estado"], r["motivo"] = estado, motivo
    if sum(r["estado"] != "funciona" for r in resultados) > len(resultados) / 2:
        print("✗ Falla más de la mitad de los enlaces: parece un problema de conexión. No se guardó nada.", file=sys.stderr)
        return 1

    previo = {}
    if args.historial and args.historial.exists():
        previo = json.loads(args.historial.read_text(encoding="utf-8"))
    comparar(resultados, previo, date.today().isoformat())
    if args.historial:
        args.historial.parent.mkdir(parents=True, exist_ok=True)
        guardar = {r["url"]: {k: r[k] for k in ("estado", "motivo", "desde", "veces", "ultima")} for r in resultados}
        args.historial.write_text(json.dumps(guardar, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(resultados, ensure_ascii=False, indent=1) if args.json else informe(resultados))
    return 0


if __name__ == "__main__":
    sys.exit(main())
