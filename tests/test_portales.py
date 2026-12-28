import io
import json
import sys
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import portales

RESPUESTA = json.dumps({"result": [
    {"title": "Andino V1 - ministerio de Prueba", "url": "https://datos.prueba.gob.ar/", "type": "gobar_ckan", "active": True},
    {"title": "Inactivo", "url": "https://viejo.gob.ar", "type": "gobar_ckan", "active": False},
]}).encode()


class Portales(unittest.TestCase):
    def obtener(self, respuestas):
        with patch("urllib.request.urlopen", side_effect=respuestas) as abrir, patch("time.sleep"), redirect_stdout(io.StringIO()):
            return portales.obtener(), abrir.call_count

    def test_reintenta_si_la_api_falla(self):
        lista, intentos = self.obtener([OSError("500"), io.BytesIO(RESPUESTA)])
        self.assertEqual(lista, [{"nombre": "Ministerio de Prueba", "url": "https://datos.prueba.gob.ar", "dominio": "datos.prueba.gob.ar"}])
        self.assertEqual(intentos, 2)

    def test_usa_el_respaldo_si_no_responde_nunca(self):
        for falla in (OSError("timeout"), io.BytesIO(b'{"result": []}')):
            lista, intentos = self.obtener([falla] * 3)
            self.assertEqual(intentos, 3)
            self.assertTrue(lista)
            self.assertTrue(all(p["nombre"] and p["url"].startswith("http") for p in lista))


if __name__ == "__main__":
    unittest.main()
