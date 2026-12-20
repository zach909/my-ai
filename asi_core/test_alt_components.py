"""Tests for asi_core/alt_components.py (standard library unittest)."""
import json
import os
import tempfile
import unittest
from unittest import mock

from asi_core import alt_components as alt


class AltComponentsTest(unittest.TestCase):
    def setUp(self):
        self.env = mock.patch.dict(os.environ, {k: v for k, v in os.environ.items() if not k.startswith("NEUROCLAW_ALT_")}, clear=True)
        self.env.start()

    def tearDown(self):
        self.env.stop()

    def test_every_flag_is_off_by_default(self):
        for f in alt.ALT_FLAGS:
            self.assertFalse(alt.alt_on(f), f)

    def test_environment_overrides(self):
        os.environ["NEUROCLAW_ALT_LION"] = "on"
        self.assertTrue(alt.alt_on("LION"))
        self.assertFalse(alt.alt_on("DFA"))
        os.environ["NEUROCLAW_ALT_ALL"] = "1"
        os.environ["NEUROCLAW_ALT_DFA"] = "off"
        self.assertTrue(alt.alt_on("SPARSEMAX"))
        self.assertFalse(alt.alt_on("DFA"))

    def test_params_and_config_file(self):
        self.assertEqual(alt.alt_param("MINP_SAMPLING", "minP", 0.1), 0.05)
        os.environ["NEUROCLAW_ALT_MINP_SAMPLING_MIN_P"] = "0.2"
        self.assertEqual(alt.alt_param("MINP_SAMPLING", "minP", 0.1), 0.2)
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as fh:
            json.dump({"flags": {"SPARSEMAX": {"enabled": True}}}, fh)
        try:
            os.environ["NEUROCLAW_ALT_CONFIG"] = fh.name
            self.assertTrue(alt.alt_on("SPARSEMAX"))
            with open(fh.name, "w") as broken:
                broken.write("{ nope")
            self.assertFalse(alt.alt_on("SPARSEMAX"))
        finally:
            os.unlink(fh.name)

    def test_unknown_flag(self):
        with self.assertRaises(KeyError):
            alt.alt_on("NOT_A_FLAG")


if __name__ == "__main__":
    unittest.main()
