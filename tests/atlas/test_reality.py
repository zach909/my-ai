"""The map of reality (atlas/reality.py): the same everywhere, honest about stand-ins, harder every time.

Run: ``python3 -m unittest discover -s tests/atlas``"""

from __future__ import annotations

import json
import math
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT))

from atlas import cli, reality as R  # noqa: E402

GOLDEN_GALAXY = ('spiral', '6968821429')
GOLDEN_STAR = [['Class', 'M'], ['Mass', '0.188 Suns'], ['Surface', '2,779 K'], ['Light', '0.00492 Suns'], ['Planets', '4 (made up)']]


class TestTheMap(unittest.TestCase):
    def test_a_made_up_place_is_the_same_on_every_computer(self):
        # Fixed answers: if one changes, everyone's shared pages stop matching their map. Change VERSION knowingly instead.
        g = R.look("galaxy-123456789")
        self.assertEqual((g["facts"][0][1], g["count"]), GOLDEN_GALAXY)
        self.assertEqual(R.look("galaxy-123456789/star-42")["facts"], GOLDEN_STAR)

    def test_every_step_down_exists_from_the_last_galaxy_to_a_quark(self):
        path, kinds = "", []
        for _ in range(8):
            here = R.look(path)
            kinds.append(here["kind"])
            if not here["inside"]:
                break
            last = int(here["count"]) - 1 if here["inside"] != "particle" else 0
            path = R.join([*R.split(path), last])
        self.assertEqual(kinds, ["universe", "galaxy", "star", "world", "molecule", "atom", "proton", "quark"])

    def test_what_is_known_is_right(self):
        earth = R.look(R.find("Earth"))
        self.assertTrue(earth["real"])
        self.assertIn(["Year", "365 days"], earth["facts"])
        self.assertAlmostEqual(math.log10(int(earth["count"])), 49.7, delta=0.3)
        water = R.look(R.find("water"))
        self.assertEqual([c["name"] for c in R.inside(water["path"])], ["oxygen atom", "hydrogen atom", "hydrogen atom"])
        self.assertEqual(R.look(R.find("electron"))["kind"], "electron")
        self.assertEqual(sum(c for _, c, _ in R.shells(26)), 26)
        self.assertAlmostEqual(R.shells(26)[-1][2], 3.75, places=6, msg="Slater's charge for iron's outer electrons")

    def test_every_plain_name_is_the_place_it_says(self):
        for name, ids in R.NAMES.items():
            here = R.look(R.find(name))
            self.assertEqual(here["path"], R.join(ids), name)
            if name not in ("home", "milky way"):
                self.assertIn(name, here["name"].lower())

    def test_places_that_do_not_exist_are_refused(self):
        for bad in ("galaxy-2000000000000", "galaxy-0/star-0/world-9", "star-1", "galaxy--1", "galaxy-01", "../etc", "galaxy-0/star-0/world-3/molecule-0/atom-3",
                    R.join(R.NAMES["electron"]) + "/quark-0", "galaxy-1/" * 9):
            with self.assertRaises(ValueError, msg=bad):
                R.look(R.find(bad))

    def test_random_places_are_real_addresses(self):
        for _ in range(30):
            self.assertTrue(R.look(R.anywhere())["path"])


class TestRunning(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.home = Path(self.tmp.name)

    def run_(self, place, **kw):
        kw.setdefault("power", "quick")
        return R.run(self.home, R.find(place), cli._save_json, **kw)

    def test_the_first_level_of_every_kind_passes_its_check_and_has_something_to_draw(self):
        for place in ("universe", "milky way", "messier 87", "large magellanic cloud", "sun", "earth", "jupiter", "galaxy-0/star-0/world-0",
                      "water", "iron", "hydrogen", "proton", "neutron", "electron", "quark", "galaxy-99/star-5", "galaxy-99/star-5/world-1"):
            r = self.run_(place)
            self.assertTrue(r["passed"], (place, r["check"]))
            self.assertTrue(r["frames"] and all(math.isfinite(c) for f in r["frames"] for p in f for c in p), place)
            json.dumps(r)

    def test_each_run_that_passes_makes_the_next_one_harder(self):
        runs = [self.run_("milky way", draw=False) for _ in range(4)]
        self.assertEqual([r["level"] for r in runs], [1, 2, 3, 4])
        self.assertEqual([int(r["asked"]) for r in runs], [32, 64, 128, 256])
        allowed = [r["check"]["allowed_pct"] for r in runs]
        self.assertEqual(allowed, sorted(allowed, reverse=True))
        self.assertEqual(R.records(self.home)[R.find("milky way")]["best"], 4)

    def test_too_hard_runs_something_similar_and_says_so(self):
        r = self.run_("milky way", level=20, draw=False)
        self.assertTrue(r["similar"])
        self.assertLess(r["ran"], int(r["asked"]))
        self.assertIsNotNone(r["alike_pct"])
        self.assertIn("ran instead", cli._say_run(r | {"next": 21, "at_limit": False}))
        self.assertFalse(R.simulate(R.find("milky way"), 1, power="quick", draw=False)["similar"])

    def test_a_stand_in_that_is_not_alike_enough_does_not_pass(self):
        real, R.allowed_unlike = R.allowed_unlike, lambda level: 0.0
        self.addCleanup(setattr, R, "allowed_unlike", real)
        r = self.run_("milky way", level=12, draw=False)
        self.assertTrue(r["exact"] and not r["passed"] and r["at_limit"])
        self.assertEqual(R.records(self.home)[r["path"]]["best"], 0)

    def test_a_run_that_misses_its_check_stays_and_takes_smaller_steps(self):
        real, R.allowed = R.allowed, lambda kind, level: 1e-12
        self.addCleanup(setattr, R, "allowed", real)
        first, second = self.run_("milky way", draw=False), self.run_("milky way", draw=False)
        self.assertFalse(first["passed"])
        self.assertEqual((first["level"], second["level"], first["fine"], second["fine"]), (1, 1, 0, 1))
        self.assertLess(second["check"]["off_pct"], first["check"]["off_pct"], "smaller steps are more accurate")

    def test_the_same_run_comes_out_the_same(self):
        a, b = (R.simulate(R.find("sun"), 5, power="quick") for _ in range(2))
        self.assertEqual(a, b)

    def test_it_carries_on_from_the_shared_wiki(self):
        self.assertEqual(self.run_("electron", shared=6, draw=False)["level"], 7)

    def test_the_top_level_is_every_real_one(self):
        r = self.run_("universe", level=999, draw=False)
        self.assertEqual((r["level"], r["asked"]), (r["top"], str(R.GALAXIES)))

    def test_the_wiki_page_says_what_it_is_and_how_far_it_got(self):
        self.run_("earth", draw=False)
        p = R.page(self.home, R.find("earth"))
        self.assertEqual(p["name"], "reality-galaxy-0-star-0-world-3")
        self.assertTrue(p["content"].split("\n\n")[1].startswith("Level 1 of "))
        self.assertIn("made up", R.page(self.home, "galaxy-55")["content"])

    def test_a_broken_record_is_not_believed(self):
        for junk in ("[]", "{", '{"galaxy-0": 5, "": {"best": "x", "runs": []}}'):
            (self.home / "reality.json").write_text(junk)
            self.assertEqual(R.records(self.home), {})


if __name__ == "__main__":
    unittest.main()
