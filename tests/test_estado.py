import socket
import ssl
import sys
import unittest
import urllib.error
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import estado

URL = "https://www.ejemplo.gob.ar/mapa"


def http(codigo):
    return urllib.error.HTTPError(URL, codigo, "", {}, None)


class Estado(unittest.TestCase):
    def revisar(self, *respuestas, url=URL):
        with patch("estado.pedir", side_effect=respuestas) as pedir, patch("time.sleep"):
            return (*estado.revisar(url), pedir.call_count)

    def test_clasifica_cada_respuesta(self):
        for respuesta, esperado in (
            ((URL, "<title>Mapa</title>" + "hola " * 400), "funciona"),
            (("https://ejemplo.gob.ar/mapa/", "<title>Mapa</title>"), "funciona"),
            ((URL, "<title>Mapa</title>El mantenimiento de rutas, en mantenimiento. " + "hola " * 400), "funciona"),
            ((URL, "<title>Sitio en mantenimiento</title>"), "dudosa"),
            (("https://otro.com/", "<title>Otro</title>"), "dudosa"),
            (http(404), "caida"),
            (http(403), "dudosa"),
        ):
            self.assertEqual(self.revisar(respuesta)[0], esperado, respuesta)

    def test_reintenta_solo_lo_pasajero(self):
        bien = (URL, "<title>Mapa</title>")
        self.assertEqual(self.revisar(http(503), bien), ("funciona", "", 2))
        self.assertEqual(self.revisar(*[urllib.error.URLError(socket.gaierror())] * 3)[::2], ("caida", 3))
        self.assertEqual(self.revisar(*[TimeoutError()] * 3)[::2], ("dudosa", 3))
        self.assertEqual(self.revisar(http(404))[2], 1)

    def test_certificado_invalido_no_es_caida(self):
        falla = urllib.error.URLError(ssl.SSLCertVerificationError())
        self.assertEqual(self.revisar(falla, (URL, "<title>Mapa</title>")), ("funciona", "certificado inválido", 2))

    def test_un_tablero_embebido_queda_para_mirar(self):
        url = "https://app.powerbi.com/view?r=x"
        self.assertEqual(self.revisar((url, "<title>Power BI</title>"), url=url)[0], "dudosa")

    def test_no_lee_la_plantilla(self):
        self.assertTrue(all(e["id"] and e["url"].startswith("http") for e in estado.enlaces()))

    def test_cuenta_revisiones_seguidas(self):
        previo = {}
        for hoy, valor, veces, desde in (
            ("2027-01-04", "caida", 1, "2027-01-04"),
            ("2027-01-04", "caida", 1, "2027-01-04"),
            ("2027-01-11", "caida", 2, "2027-01-04"),
            ("2027-01-18", "funciona", 1, "2027-01-18"),
        ):
            r = {"url": URL, "estado": valor}
            estado.comparar([r], previo, hoy)
            self.assertEqual((r["veces"], r["desde"]), (veces, desde))
            previo = {URL: r}
        self.assertTrue(r["cambio"])


if __name__ == "__main__":
    unittest.main()
