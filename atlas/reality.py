"""Reality on the map: every galaxy down to every particle, and a simulation of any of it.

The universe is far too big to write down (about 10^80 particles), so nothing here is a list. Every place has an address,

    galaxy-0/star-0/world-3/molecule-0/atom-0/particle-9/quark-1

and what is there is worked out from the address alone, the same on every computer. That is what makes it one shared map:
two people who open the same address see the same thing without sending each other anything. A few places are real and
measured (the Milky Way, the Sun, its planets, eight galaxies, five stars); everything else is made up from what is typical, and every
place says which of the two it is.

``run`` simulates a place. Level 1 is small. Each run that passes its own check moves the place up a level, and each level
asks for twice as many bodies and a smaller error, up to the level where every real one would be there. When a level asks for more than the power allows, a *similar* thing is
run instead: fewer dots, each standing for more of the real ones. The result always says so, and says how alike a run with
half as many dots came out, which is the honest measure of how far the stand-in can be trusted. Each level needs them
more alike, so a place stops where the power given runs out, and more power takes it further.

The check is always something known without the simulation: energy must not appear or vanish, space must grow the way
Friedmann's equation says, an electron cloud must have the energy the formula gives. A run that misses it does not pass.

Standard library only, no network. Records are kept in ``reality.json`` in the map's folder."""

from __future__ import annotations

import hashlib
import json
import math
import random
import re
import secrets
from pathlib import Path

VERSION = "1"                 # part of every seed: change it and the whole made-up universe changes for everyone
GALAXIES = 2_000_000_000_000  # an estimate (Conselice 2016); later ones are several times lower
PARTS = ("galaxy", "star", "world", "molecule", "atom", "particle", "quark")
PART_RE = re.compile(r"^(" + "|".join(PARTS) + r")-(0|[1-9][0-9]{0,69})$")
MAX_LEVEL = 40
POWER = {"quick": 700_000, "normal": 3_000_000, "strong": 20_000_000}   # pair forces one run may work out
FRAMES = 60
DRAWN = 300
KEEP_PLACES, KEEP_RUNS = 500, 10
AMU, EARTH_KG, SUN_KG = 1.66053907e-27, 5.972e24, 1.989e30
OORT = 1_000_000_000_000      # comets round a star like the Sun, an estimate


class NoSuchPlace(ValueError):
    pass


# ---- what is known ----------------------------------------------------------------------------------------------

# name, kind, stars, width in light years, spin km/s, distance in light years. Rounded; the star counts are estimates.
REAL_GALAXIES = [
    ("Milky Way", "spiral", 200_000_000_000, 100_000, 230, 0),
    ("Andromeda", "spiral", 1_000_000_000_000, 152_000, 250, 2_500_000),
    ("Triangulum", "spiral", 40_000_000_000, 60_000, 100, 2_730_000),
    ("Large Magellanic Cloud", "irregular", 20_000_000_000, 32_000, 70, 160_000),
    ("Small Magellanic Cloud", "irregular", 3_000_000_000, 19_000, 60, 200_000),
    ("Messier 87", "elliptical", 1_000_000_000_000, 130_000, 400, 53_500_000),
    ("Sombrero", "spiral", 100_000_000_000, 50_000, 350, 31_000_000),
    ("Whirlpool", "spiral", 100_000_000_000, 77_000, 200, 31_000_000),
]
# name, class, mass (Suns), temperature K, light (Suns)
REAL_STARS = [
    ("Sun", "G", 1.0, 5772, 1.0),
    ("Proxima Centauri", "M", 0.122, 2990, 0.0016),
    ("Sirius A", "A", 2.06, 9940, 25.4),
    ("Barnard's Star", "M", 0.16, 3200, 0.0035),
    ("Vega", "A", 2.1, 9600, 40.0),
]
# name, kind, mass (Earths), radius km, distance (AU), eccentricity, temperature K
SUN_WORLDS = [
    ("Mercury", "rocky", 0.0553, 2440, 0.387, 0.206, 440),
    ("Venus", "rocky", 0.815, 6052, 0.723, 0.007, 737),
    ("Earth", "watery", 1.0, 6371, 1.0, 0.017, 288),
    ("Mars", "rocky", 0.107, 3390, 1.524, 0.093, 210),
    ("Jupiter", "gas giant", 317.8, 69911, 5.203, 0.049, 165),
    ("Saturn", "gas giant", 95.2, 58232, 9.537, 0.054, 134),
    ("Uranus", "ice giant", 14.5, 25362, 19.19, 0.047, 76),
    ("Neptune", "ice giant", 17.1, 24622, 30.07, 0.009, 72),
]
# class: share of stars, mass range, temperature range, typical share is rounded
STAR_CLASSES = [("M", 0.765, (0.08, 0.45), (2400, 3700)), ("K", 0.121, (0.45, 0.8), (3700, 5200)),
                ("G", 0.076, (0.8, 1.04), (5200, 6000)), ("F", 0.03, (1.04, 1.4), (6000, 7500)),
                ("A", 0.0063, (1.4, 2.1), (7500, 10000)), ("B", 0.0016, (2.1, 16), (10000, 30000)),
                ("O", 0.0001, (16, 60), (30000, 45000))]
ELEMENTS = {"H": ("hydrogen", 1, 0, 1.008), "He": ("helium", 2, 2, 4.0026), "C": ("carbon", 6, 6, 12.011),
            "N": ("nitrogen", 7, 7, 14.007), "O": ("oxygen", 8, 8, 15.999), "Mg": ("magnesium", 12, 12, 24.305),
            "Si": ("silicon", 14, 14, 28.085), "Fe": ("iron", 26, 30, 55.845)}
# formula: name, atoms, the bonds between them (none: single atoms)
MOLECULES = {
    "H2O": ("water", ["O", "H", "H"], [(0, 1), (0, 2)]), "N2": ("nitrogen gas", ["N", "N"], [(0, 1)]),
    "O2": ("oxygen gas", ["O", "O"], [(0, 1)]), "CO2": ("carbon dioxide", ["C", "O", "O"], [(0, 1), (0, 2)]),
    "SiO2": ("quartz", ["Si", "O", "O"], [(0, 1), (0, 2)]),
    "MgSiO3": ("rock (magnesium silicate)", ["Si", "O", "O", "O", "Mg"], [(0, 1), (0, 2), (0, 3), (3, 4)]),
    "Fe": ("iron", ["Fe"], []), "He": ("helium", ["He"], []), "H": ("hydrogen", ["H"], []),
    "H2": ("hydrogen gas", ["H", "H"], [(0, 1)]), "CH4": ("methane", ["C", "H", "H", "H", "H"], [(0, 1), (0, 2), (0, 3), (0, 4)]),
    "NH3": ("ammonia", ["N", "H", "H", "H"], [(0, 1), (0, 2), (0, 3)]),
}
# What each kind of world is made of, by number of molecules. Rough. The first few addresses hold one of each, in this order.
MADE_OF = {
    "star": [("H", 0.92), ("He", 0.08)],
    "watery": [("H2O", 0.001), ("N2", 0.0001), ("O2", 0.0001), ("CO2", 0.0001), ("SiO2", 0.1), ("MgSiO3", 0.4), ("Fe", 0.4987)],
    "rocky": [("SiO2", 0.12), ("MgSiO3", 0.42), ("Fe", 0.4597), ("CO2", 0.0002), ("N2", 0.0001)],
    "gas giant": [("H2", 0.86), ("He", 0.136), ("CH4", 0.002), ("NH3", 0.001), ("H2O", 0.001)],
    "ice giant": [("H2O", 0.45), ("CH4", 0.1), ("NH3", 0.1), ("H2", 0.28), ("He", 0.07)],
}


def formula_mass(formula: str) -> float:
    return sum(ELEMENTS[a][3] for a in MOLECULES[formula][1])


# ---- numbers people can read ------------------------------------------------------------------------------------

_BIG = ((10 ** 12, "trillion"), (10 ** 9, "billion"), (10 ** 6, "million"))


def say(n) -> str:
    """2000000000000 -> '2 trillion'; past 10^15 -> '1.33 x 10^50'."""
    if n >= 10 ** 15:
        e = len(str(int(n))) - 1
        lead = int(n) / 10 ** e
        if round(lead, 2) >= 10:
            lead, e = lead / 10, e + 1
        return f"{lead:.3g} x 10^{e}"
    for size, word in _BIG:
        if n >= size:
            return f"{n / size:.3g} {word}"
    return f"{n:,.0f}" if n == int(n) or n >= 100 else f"{n:.3g}"


def _many(count, what) -> str:
    if not what:
        return "nothing known"
    return f"{say(count)} {what if count == 1 else 'galaxies' if what == 'galaxy' else what + 's'}"


def _times(x, what) -> str:
    return f"{x:g} {what}{'' if x == 1 else 's'}"


# ---- the map ----------------------------------------------------------------------------------------------------

def _rng(*key) -> random.Random:
    """The same numbers for the same place on every computer (only ``random()`` is used: its sequence is promised)."""
    seed = "/".join(["neuroclaw-reality", VERSION, *map(str, key)])
    return random.Random(int.from_bytes(hashlib.sha256(seed.encode()).digest(), "big"))


def _between(r, lo, hi):
    return lo + (hi - lo) * r.random()


def _normal(r):
    return math.sqrt(-2 * math.log(1 - r.random())) * math.cos(2 * math.pi * r.random())


def _pick(r, weighted):
    x = r.random() * sum(w for _, w in weighted)
    for item, w in weighted:
        x -= w
        if x < 0:
            return item
    return weighted[-1][0]


def split(path: str) -> list:
    """'galaxy-0/star-0' -> [0, 0]. Refuses anything that is not an address."""
    path = (path or "").strip().strip("/")
    if path in ("", "universe"):
        return []
    out = []
    parts = path.split("/")
    if len(parts) > len(PARTS):
        raise NoSuchPlace("nothing is smaller than a quark or an electron on this map")
    for want, part in zip(PARTS, parts):
        m = PART_RE.match(part)
        if not m or m.group(1) != want:
            raise NoSuchPlace(f"not an address: expected {want}-NUMBER, got {part[:40]!r}")
        out.append(int(m.group(2)))
    return out


def join(ids) -> str:
    return "/".join(f"{p}-{i}" for p, i in zip(PARTS, ids))


NAMES = {"milky way": [0], "home": [0, 0, 3], "sun": [0, 0], "water": [0, 0, 3, 0], "electron": [0, 0, 0, 0, 0, 1],
         "proton": [0, 0, 0, 0, 0, 0], "neutron": [0, 0, 0, 1, 0, 2], "quark": [0, 0, 0, 0, 0, 0, 0],
         "hydrogen": [0, 0, 0, 0, 0], "iron": [0, 0, 3, 6, 0]}
NAMES.update({g[0].lower(): [i] for i, g in enumerate(REAL_GALAXIES)})
NAMES.update({s[0].lower(): [0, i] for i, s in enumerate(REAL_STARS)})
NAMES.update({w[0].lower(): [0, 0, i + 1] for i, w in enumerate(SUN_WORLDS)})


def find(text: str) -> str:
    """An address, or the plain name of a real place ('earth', 'milky way', 'electron'), as an address."""
    key = " ".join((text or "").lower().split())
    key = re.sub(r"^the ", "", key)
    return join(NAMES[key]) if key in NAMES else join(split(key))


def _galaxy(i):
    if i < len(REAL_GALAXIES):
        name, kind, stars, width, spin, away = REAL_GALAXIES[i]
        return {"name": name, "real": True, "type": kind, "stars": stars, "width": width, "spin": spin, "away": away}
    r = _rng("galaxy", i)
    kind = _pick(r, [("spiral", 0.6), ("irregular", 0.25), ("elliptical", 0.15)])
    mid = {"spiral": 10.3, "irregular": 8.8, "elliptical": 10.6}[kind]
    stars = int(10 ** min(12.7, max(7.5, mid + 0.6 * _normal(r))))
    return {"name": f"Galaxy {i:,}", "real": False, "type": kind, "stars": stars,
            "width": int(1.0e5 * (stars / 2e11) ** 0.35), "spin": int(230 * (stars / 2e11) ** 0.25),
            "away": int(4.6e10 * r.random() ** (1 / 3))}


def _star(g, i):
    if g == 0 and i < len(REAL_STARS):
        name, cls, mass, temp, light = REAL_STARS[i]
        return {"name": name, "real": True, "class": cls, "mass": mass, "temp": temp, "light": light}
    r = _rng("star", g, i)
    cls, _, (lo, hi), (cold, hot) = _pick(r, [(c, c[1]) for c in STAR_CLASSES])
    x = r.random()
    mass = lo + (hi - lo) * x
    light = 0.23 * mass ** 2.3 if mass < 0.43 else mass ** 4 if mass < 2 else 1.4 * mass ** 3.5
    return {"name": f"Star {i:,}", "real": False, "class": cls, "mass": round(mass, 3), "temp": int(cold + (hot - cold) * x),
            "light": float(f"{light:.3g}")}


def _worlds(g, i, star):
    """World 0 is the star itself; the planets follow, nearest first."""
    sun = {"name": star["name"] + " (the star itself)", "real": star["real"], "type": "star", "mass": star["mass"] * SUN_KG / EARTH_KG,
           "radius": int(695_700 * star["mass"] ** 0.8), "au": 0.0, "ecc": 0.0, "temp": star["temp"]}
    if g == 0 and i == 0:
        return [sun] + [{"name": n, "real": True, "type": k, "mass": m, "radius": r, "au": a, "ecc": e, "temp": t}
                        for n, k, m, r, a, e, t in SUN_WORLDS]
    r = _rng("worlds", g, i)
    out = [sun]
    au = _between(r, 0.03, 0.4) * math.sqrt(star["mass"])
    frost = 2.7 * math.sqrt(star["light"])
    for k in range(1 + int(r.random() * 8)):
        temp = 279 * star["light"] ** 0.25 / math.sqrt(au)
        big = r.random()
        if au > frost and big < 0.4:
            kind, mass = "gas giant", 10 ** _between(r, 1.7, 3.0)
        elif au > frost:
            kind, mass = "ice giant", 10 ** _between(r, 0.8, 1.6)
        else:
            mass = 10 ** _between(r, -1.3, 0.8)
            kind = "watery" if 240 < temp < 330 and big < 0.5 else "rocky"
        size = {"gas giant": 70_000, "ice giant": 6371 * mass ** 0.5}.get(kind, 6371 * mass ** 0.28)
        out.append({"name": f"World {k + 1}", "real": False, "type": kind, "mass": float(f"{mass:.3g}"), "radius": int(size),
                    "au": round(au, 4), "ecc": round(0.15 * r.random(), 3), "temp": int(temp)})
        au *= _between(r, 1.4, 2.2)
    return out


def _count_molecules(world) -> int:
    made = MADE_OF[world["type"]]
    mean = sum(w * formula_mass(f) for f, w in made) / sum(w for _, w in made)
    return int(world["mass"] * EARTH_KG / (mean * AMU))


def _need(what, i, count):
    if i >= count:
        raise NoSuchPlace(f"there is no {what}-{i}: this one has {say(count)} (the first is {what}-0)")


def look(path: str) -> dict:
    """Everything about one place. The counts can have 50 digits, so they are given as text."""
    ids = split(path)
    fact = lambda *kv: [list(x) for x in kv]     # noqa: E731
    crumbs = [{"path": "", "name": "The universe"}]

    def node(kind, name, real, facts, inside, count, about, **private):
        return {"path": join(ids), "kind": kind, "name": name, "real": real, "facts": facts, "inside": inside,
                "count": str(count), "count_say": _many(count, inside), "about": about, "crumbs": crumbs, "_": private}

    if not ids:
        return node("universe", "The universe", True, fact(
            ("Age", "13.8 billion years"), ("Width we can see", "93 billion light years"),
            ("Galaxies", "2 trillion (an estimate; others are several times lower)"),
            ("Made of", "5% atoms, 27% dark matter, 68% dark energy")), "galaxy", GALAXIES,
            "Everything. Pick a galaxy, and keep going until there is nothing smaller.")

    _need("galaxy", ids[0], GALAXIES)
    g = _galaxy(ids[0])
    if len(ids) == 1:
        return node("galaxy", g["name"], g["real"], fact(
            ("Type", g["type"]), ("Stars", say(g["stars"])), ("Width", f"{say(g['width'])} light years"),
            ("Spin", f"{g['spin']} km/s"), ("Distance from us", f"{say(g['away'])} light years" if g["away"] else "we are in it")),
            "star", g["stars"], "Stars, gas and dark matter going round a middle.", g=g)
    crumbs.append({"path": join(ids[:1]), "name": g["name"]})

    _need("star", ids[1], g["stars"])
    s = _star(ids[0], ids[1])
    worlds = _worlds(ids[0], ids[1], s)
    if len(ids) == 2:
        return node("star", s["name"], s["real"], fact(
            ("Class", s["class"]), ("Mass", _times(s["mass"], "Sun")), ("Surface", f"{s['temp']:,} K"), ("Light", _times(s["light"], "Sun")),
            ("Planets", str(len(worlds) - 1) + ("" if ids[:2] == [0, 0] else " (made up)"))),
            "world", len(worlds), "A star and what goes round it. World 0 is the star itself.", s=s, worlds=worlds)
    crumbs.append({"path": join(ids[:2]), "name": s["name"]})

    _need("world", ids[2], len(worlds))
    w = worlds[ids[2]]
    molecules = _count_molecules(w)
    if len(ids) == 3:
        mass = _times(float(f"{w['mass'] * EARTH_KG / SUN_KG:.3g}"), "Sun") if w["type"] == "star" else _times(w["mass"], "Earth")
        facts = [("Type", w["type"]), ("Mass", mass), ("Radius", f"{w['radius']:,} km"),
                 ("Surface" if w["type"] == "star" else "Temperature", f"{w['temp']:,} K")]
        if w["au"]:
            facts += [("Distance from its star", f"{w['au']:g} AU"), ("Year", f"{math.sqrt(w['au'] ** 3 / s['mass']) * 365.25:,.0f} days")]
        return node("world", w["name"], w["real"], fact(*facts), "molecule", molecules,
                    "Made mostly of " + ", ".join(MOLECULES[f][0] for f, _ in sorted(MADE_OF[w["type"]], key=lambda x: -x[1])[:3]) + ".", w=w)
    crumbs.append({"path": join(ids[:3]), "name": w["name"]})

    _need("molecule", ids[3], molecules)
    made = MADE_OF[w["type"]]
    f = made[ids[3]][0] if ids[3] < len(made) else _pick(_rng("molecule", *ids[:4]), made)
    name, atoms, bonds = MOLECULES[f]
    state = "gas" if f in ("N2", "O2", "CO2", "H2", "He", "CH4", "NH3", "H") else "liquid" if f == "H2O" else "solid"
    if len(ids) == 4:
        return node("molecule", f"{name} ({f})", False, fact(
            ("Formula", f), ("Atoms", str(len(atoms))), ("Mass", f"{formula_mass(f):.4g} u"), ("In", w["name"])),
            "atom", len(atoms), "The kind is real; which one sits at this address is made up." if bonds else
            "A single atom: this one does not join others here.", f=f, w=w, state=state)
    crumbs.append({"path": join(ids[:4]), "name": name})

    _need("atom", ids[4], len(atoms))
    el, z, n, amu = ELEMENTS[atoms[ids[4]]]
    if len(ids) == 5:
        return node("atom", f"{el} atom", False, fact(
            ("Protons", str(z)), ("Neutrons", str(n)), ("Electrons", str(z)), ("Mass", f"{amu:g} u"), ("Size", "about 0.1 billionths of a metre")),
            "particle", 2 * z + n, "A tiny heavy middle with electrons as a cloud round it.", z=z)
    crumbs.append({"path": join(ids[:5]), "name": f"{el} atom"})

    _need("particle", ids[5], 2 * z + n)
    kind = "proton" if ids[5] < z else "neutron" if ids[5] < z + n else "electron"
    if len(ids) == 6:
        facts = {"proton": [("Charge", "+1"), ("Mass", "938.272 MeV"), ("Width", "0.84 x 10^-15 m (radius)"), ("Lives", "longer than anyone has measured")],
                 "neutron": [("Charge", "0"), ("Mass", "939.565 MeV"), ("Alone it lives", "about 15 minutes"), ("Inside this atom", "it is stable")],
                 "electron": [("Charge", "-1"), ("Mass", "0.511 MeV"), ("Width", "none anyone has found"), ("Spin", "1/2")]}[kind]
        return node(kind, kind, False, fact(*facts), None if kind == "electron" else "quark", 0 if kind == "electron" else 3,
                    "Nothing smaller has been found inside it." if kind == "electron" else "Three quarks held by the strong force.")
    if kind == "electron":
        raise NoSuchPlace("nothing smaller has been found inside an electron")
    crumbs.append({"path": join(ids[:6]), "name": kind})

    _need("quark", ids[6], 3)
    q = ("up", "up", "down")[ids[6]] if kind == "proton" else ("up", "down", "down")[ids[6]]
    return node("quark", f"{q} quark", False, fact(
        ("Charge", "+2/3" if q == "up" else "-1/3"), ("Mass", "about 2.2 MeV" if q == "up" else "about 4.7 MeV"), ("Width", "none anyone has found")),
        None, 0, "The bottom of the map. A quark is never found alone, so running it runs the " + kind + " it is in.")


def _note(place) -> str:
    f = dict(place["facts"])
    return {"galaxy": lambda: f"{f['Type']}, {f['Stars']} stars", "star": lambda: f"class {f['Class']}, {f['Mass']}",
            "world": lambda: f"{f['Type']}, {f['Mass']}", "molecule": lambda: f["Mass"],
            "atom": lambda: f"{f['Protons']} proton{'s' * (f['Protons'] != '1')}, {f['Neutrons']} neutrons"}.get(
                place["kind"], lambda: f"charge {f['Charge']}, {f['Mass']}")()


def inside(path: str, start: int = 0, limit: int = 12) -> list:
    """The places inside a place, from number ``start``."""
    here = look(path)
    if not here["inside"]:
        return []
    ids, count, out = split(path), int(here["count"]), []
    for i in range(max(0, start), min(count, max(0, start) + max(1, min(50, limit)))):
        c = look(join([*ids, i]))
        out.append({"path": c["path"], "n": str(i), "kind": c["kind"], "name": c["name"], "real": c["real"],
                    "note": _note(c)})
    return out


def anywhere(depth: int = 7) -> str:
    """The address of somewhere at random, ``depth`` steps down (less when there is nothing further inside)."""
    ids = []
    for _ in range(max(1, min(len(PARTS), depth))):
        here = look(join(ids))
        if not here["inside"]:
            break
        ids.append(secrets.randbelow(int(here["count"])))
    return join(ids)


# ---- the simulations --------------------------------------------------------------------------------------------
#
# Each one takes (place, n, fine, rng): how many dots, and how many times the time step has been halved. It gives back
# frames to draw, ``check`` = (what, expected, got, error as a fraction) and ``metric``, one number a smaller run is compared by.

def _frames(keep, pos, scale):
    keep.append([[int(max(-9999, min(9999, 1000 * c / scale))) for c in p] for p in pos[:DRAWN]])


def _leapfrog(x, v, force, dt, steps, keep, scale, wrap=0.0):
    """Kick, drift, kick. ``force(x)`` gives (accelerations, potential energy). Returns the energy left at the end."""
    n = len(x)
    a, pot = force(x)
    every = max(1, steps // FRAMES)
    if keep is not None:
        _frames(keep, x, scale)
    for s in range(1, steps + 1):
        for i in range(n):
            vi, ai, xi = v[i], a[i], x[i]
            for d in (0, 1, 2):
                vi[d] += 0.5 * dt * ai[d]
                xi[d] += dt * vi[d]
                if wrap and abs(xi[d]) > wrap / 2:
                    xi[d] -= wrap * math.floor(xi[d] / wrap + 0.5)
        a, pot = force(x)
        for i in range(n):
            vi, ai = v[i], a[i]
            for d in (0, 1, 2):
                vi[d] += 0.5 * dt * ai[d]
        if keep is not None and s % every == 0:
            _frames(keep, x, scale)
    return pot


def _gravity(x, m, soft2):
    """Every pair pulls on every other. ``m`` is G times each mass (all the same)."""
    n = len(x)
    a = [[0.0, 0.0, 0.0] for _ in range(n)]
    pot = 0.0
    for i in range(n):
        xi, yi, zi = x[i]
        ax = ay = az = 0.0
        for j in range(i + 1, n):
            p = x[j]
            dx, dy, dz = p[0] - xi, p[1] - yi, p[2] - zi
            r2 = dx * dx + dy * dy + dz * dz + soft2
            u = m / math.sqrt(r2)
            pot -= u
            f = u / r2
            ax += f * dx
            ay += f * dy
            az += f * dz
            b = a[j]
            b[0] -= f * dx
            b[1] -= f * dy
            b[2] -= f * dz
        b = a[i]
        b[0] += ax
        b[1] += ay
        b[2] += az
    return a, pot * m


def _ball(r):
    while True:
        p = [2 * r.random() - 1 for _ in range(3)]
        if sum(c * c for c in p) <= 1:
            return p


def _kinetic(v):
    return 0.5 * sum(c * c for p in v for c in p)


def _kept(before, after, size):
    """Energy must stay what it was. In percent, because the units mean nothing to anyone; ``size`` is the energy of the motion."""
    drift = (after - before) / size
    return "energy kept, in percent", 100.0, 100 * (1 + drift), abs(drift)


def _rms(x):
    return math.sqrt(sum(c * c for p in x for c in p) / len(x))


def _sim_universe(place, n, fine, r, draw):
    """A ball of galaxies flying apart while gravity pulls and dark energy pushes, for the next 14 billion years."""
    matter, dark = 0.3, 0.7                       # time in units of 1/H0 (about 14 billion years), size in today's radius
    m = 0.5 * matter / n
    x = [_ball(r) for _ in range(n)]
    v = [list(p) for p in x]
    start = _rms(x)

    def force(x):
        a, pot = _gravity(x, m, 0.05 ** 2)
        for i, p in enumerate(x):
            for d in (0, 1, 2):
                a[i][d] += dark * p[d]
            pot -= 0.5 * dark * m * sum(c * c for c in p)
        return a, pot
    steps = 60 * 2 ** fine
    keep = [] if draw else None
    _leapfrog(x, v, force, 1.0 / steps, steps, keep, 2.9)
    size, speed = 1.0, 1.0                        # the same thing by Friedmann's equation, in tiny steps
    for _ in range(20000):
        speed += (dark * size - 0.5 * matter / size ** 2) / 20000
        size += speed / 20000
    got = _rms(x) / start
    return {"frames": keep, "check": ("growth of space in 14 billion years (Friedmann's equation)", size, got, abs(got / size - 1)),
            "metric": got, "shows": f"In 14 billion years these galaxies end up {got:.2f} times further apart."}


def _sim_galaxy(place, n, fine, r, draw):
    """Clumps of stars going round in a halo of dark matter, pulling on each other too."""
    g = place["_"]["g"]
    flat = {"spiral": 0.04, "irregular": 0.3, "elliptical": 0.7}[g["type"]]
    core2, share = 0.15 ** 2, 0.1                 # speed 1 = the galaxy's spin, size 1 = its radius
    m = share / n
    x, v = [], []
    for _ in range(n):
        rad = min(1.3, 0.05 - 0.3 * math.log(1 - 0.97 * r.random()))
        ang = 2 * math.pi * r.random()
        if g["type"] == "spiral":                 # start on two arms, which then wind up by themselves
            ang = (ang * 0.25 + (math.pi if r.random() < 0.5 else 0)) + 3.2 * math.log(rad + 0.1)
        speed = rad / math.sqrt(rad * rad + core2)
        x.append([rad * math.cos(ang), rad * math.sin(ang), flat * rad * _normal(r)])
        v.append([-speed * math.sin(ang) + 0.05 * _normal(r), speed * math.cos(ang) + 0.05 * _normal(r), flat * 0.3 * _normal(r)])

    def force(x):
        a, pot = _gravity(x, m, 0.05 ** 2)
        for i, p in enumerate(x):
            r2 = p[0] * p[0] + p[1] * p[1] + p[2] * p[2] + core2
            for d in (0, 1, 2):
                a[i][d] -= p[d] / r2
            pot += 0.5 * m * math.log(r2)
        return a, pot
    before = m * _kinetic(v) + force(x)[1]
    steps = 150 * 2 ** fine
    keep = [] if draw else None
    pot = _leapfrog(x, v, force, 4.5 / steps, steps, keep, 1.3)
    after = m * _kinetic(v) + pot
    years = 4.5 * (g["width"] / 2 * 9.461e12 / g["spin"]) / 3.156e7
    return {"frames": keep, "check": _kept(before, after, m * _kinetic(v)), "metric": _rms(x),
            "shows": f"{say(years)} years of {place['name']} turning at {g['spin']} km/s."}


def _sim_star(place, n, fine, r, draw):
    """The planets pull on each other and on n small bodies (rocks and comets), which are too light to pull back."""
    s, worlds = place["_"]["s"], place["_"]["worlds"][1:]
    gm = 4 * math.pi ** 2                          # AU, years, Suns
    big = [gm * s["mass"]] + [gm * w["mass"] * EARTH_KG / SUN_KG for w in worlds]
    inner, outer = worlds[0]["au"], worlds[-1]["au"]
    x, v = [[0.0, 0.0, 0.0]], [[0.0, 0.0, 0.0]]
    small = [(_between(r, 0.8 * inner, 1.25 * outer), 0.1 * r.random(), 0.05) for _ in range(n)]
    for au, ecc, tilt in [(w["au"], w["ecc"], 0.02) for w in worlds] + small:
        turn, lean = 2 * math.pi * r.random(), tilt * _normal(r)
        q = au * (1 - ecc)
        speed = math.sqrt(big[0] * (1 + ecc) / q)
        x.append([q * math.cos(turn), q * math.sin(turn), 0.0])
        v.append([-speed * math.sin(turn) * math.cos(lean), speed * math.cos(turn) * math.cos(lean), speed * math.sin(lean)])
    k = len(big)
    total = sum(big)
    for d in (0, 1, 2):                           # the middle of all the mass stays still
        drift = sum(big[i] * v[i][d] for i in range(k)) / total
        for p in v:
            p[d] -= drift

    def force(x):
        a = [[0.0, 0.0, 0.0] for _ in x]
        pot = 0.0
        for j in range(k):
            px, py, pz = x[j]
            gmj = big[j]
            for i in range(j + 1, len(x)):
                p = x[i]
                dx, dy, dz = px - p[0], py - p[1], pz - p[2]
                r2 = dx * dx + dy * dy + dz * dz + 1e-8
                u = 1 / math.sqrt(r2)
                f = u / r2
                b = a[i]
                b[0] += gmj * f * dx
                b[1] += gmj * f * dy
                b[2] += gmj * f * dz
                if i < k:
                    gi, b = big[i], a[j]
                    b[0] -= gi * f * dx
                    b[1] -= gi * f * dy
                    b[2] -= gi * f * dz
                    pot -= gmj * gi * u
        return a, pot
    move = lambda: sum(0.5 * big[i] * sum(c * c for c in v[i]) for i in range(k))     # noqa: E731
    before = move() + force(x)[1]
    year = math.sqrt(inner ** 3 / s["mass"])
    steps = 360 * 2 ** fine
    keep = [] if draw else None
    pot = _leapfrog(x, v, force, 6 * year / steps, steps, keep, 1.3 * outer)
    after = move() + pot
    return {"frames": keep, "big": k, "check": _kept(before, after, abs(before)),
            "metric": _rms(x[k:]), "shows": f"{6 * year * 365.25:,.0f} days round {place['name']}: {k - 1} planets and {n:,} small bodies."}


def _box(n_mol, kinds, bonds, density, heat, fine, r, draw, steps):
    """Balls in a box whose walls join up: they pull when near and push when touching (Lennard-Jones), and bonds are springs."""
    per = len(kinds)
    n = n_mol * per
    side = (n / density) ** (1 / 3)
    cells = math.ceil(n_mol ** (1 / 3) - 1e-9)
    gap, x = side / cells, []
    for c in range(n_mol):
        at = [(c // cells ** d % cells + 0.5) * gap - side / 2 for d in (0, 1, 2)]
        spots = [at]
        for a, b in bonds:                        # each atom one bond length from the one it hangs on
            while True:
                way = _ball(r)
                size = math.sqrt(sum(q * q for q in way))
                spot = [spots[a][d] + 0.5 * way[d] / (size or 1) for d in (0, 1, 2)]
                if size > 0.1 and all(math.dist(spot, s) > 0.45 for s in spots):
                    spots.append(spot)
                    break
        x.extend([list(s) for s in spots])
    v = [[math.sqrt(heat) * _normal(r) for _ in range(3)] for _ in range(n)]
    for d in (0, 1, 2):
        mean = sum(p[d] for p in v) / n
        for p in v:
            p[d] -= mean
    ball = 0.6 if bonds else 1.0
    cut = min(2.5 * ball, side / 2)
    cut2, s6 = cut * cut, ball ** 6
    ic6 = s6 / cut2 ** 3
    fc = 24 * (2 * ic6 * ic6 - ic6) / cut         # both the pull and the energy reach zero at the cut
    uc = 4 * (ic6 * ic6 - ic6)
    half = side / 2

    def force(x):
        a = [[0.0, 0.0, 0.0] for _ in range(n)]
        pot = 0.0
        for i in range(n):
            xi, yi, zi = x[i]
            ai = a[i]
            for j in range((i // per + 1) * per, n):
                p = x[j]
                dx = xi - p[0]
                if dx > half:
                    dx -= side
                elif dx < -half:
                    dx += side
                if dx > cut or dx < -cut:
                    continue
                dy = yi - p[1]
                if dy > half:
                    dy -= side
                elif dy < -half:
                    dy += side
                dz = zi - p[2]
                if dz > half:
                    dz -= side
                elif dz < -half:
                    dz += side
                r2 = dx * dx + dy * dy + dz * dz
                if r2 >= cut2 or r2 == 0:
                    continue
                far = math.sqrt(r2)
                i6 = s6 / (r2 * r2 * r2)
                pot += 4 * (i6 * i6 - i6) - uc + fc * (far - cut)
                f = 24 * (2 * i6 * i6 - i6) / r2 - fc / far
                ai[0] += f * dx
                ai[1] += f * dy
                ai[2] += f * dz
                b = a[j]
                b[0] -= f * dx
                b[1] -= f * dy
                b[2] -= f * dz
        for c in range(0, n, per):
            for p, q in bonds:
                i, j = c + p, c + q
                d3 = [x[i][d] - x[j][d] for d in (0, 1, 2)]
                d3 = [c1 - side * math.floor(c1 / side + 0.5) for c1 in d3]
                far = math.sqrt(sum(q1 * q1 for q1 in d3)) or 1e-9
                pull = 300 * (far - 0.5)
                pot += 0.5 * pull * (far - 0.5)
                for d in (0, 1, 2):
                    a[i][d] -= pull * d3[d] / far
                    a[j][d] += pull * d3[d] / far
        return a, pot
    # Settle first: the box starts on a grid, which is not how anything really sits.
    dt = 0.004 / math.sqrt(max(1.0, heat))
    for _ in range(40):                           # ease apart any that touch, a little at a time
        a, _pot = force(x)
        for p, f in zip(x, a):
            size = math.sqrt(f[0] ** 2 + f[1] ** 2 + f[2] ** 2)
            for d in (0, 1, 2):
                p[d] += f[d] * min(0.0005, 0.03 / (size or 1))
                p[d] -= side * math.floor(p[d] / side + 0.5)
    for _ in range(3):
        _leapfrog(x, v, force, dt / 2, steps // 12, None, 1, side)
        hot = 2 * _kinetic(v) / (3 * n)
        for p in v:
            for d in (0, 1, 2):
                p[d] *= math.sqrt(heat / hot)
    before = _kinetic(v) + force(x)[1]
    keep, seen = [] if draw else None, [0.0, 0]
    steps *= 2 ** fine

    def watched(x):
        a, pot = force(x)
        seen[0] += pot
        seen[1] += 1
        return a, pot
    pot = _leapfrog(x, v, watched, dt / 2 ** fine, steps, keep, side / 2, side)
    after = _kinetic(v) + pot
    return {"frames": keep, "check": _kept(before, after, _kinetic(v)),
            "metric": 2 * (before - seen[0] / seen[1]) / (3 * n), "per": per, "side": side}


def _sim_world(place, n, fine, r, draw):
    """A speck of the world: its molecules as round balls, bouncing at its heat."""
    w = place["_"]["w"]
    density, heat = {"star": (0.35, 6.0), "gas giant": (0.35, 1.6), "ice giant": (0.6, 1.3), "watery": (0.8, 0.9), "rocky": (0.9, 0.5)}[w["type"]]
    out = _box(n, ["ball"], [], density, heat, fine, r, draw, 160)
    out["shows"] = f"{n:,} molecules of {place['name']} as round balls, in a box you could never see."
    return out


def _sim_molecule(place, n, fine, r, draw):
    f, state = place["_"]["f"], place["_"]["state"]
    _, atoms, bonds = MOLECULES[f]
    density, heat = {"gas": (0.15, 1.5), "liquid": (0.9, 0.9), "solid": (0.95, 0.4)}[state]
    out = _box(n, atoms, bonds, density * (1.6 if bonds else 1), heat, fine, r, draw, 200)
    out["kinds"] = atoms
    out["shows"] = f"{n:,} x {place['name']}, each bond a spring. The angles between bonds are left free, which real ones are not."
    return out


SHELLS = [(1, "s", 2), (2, "s", 2), (2, "p", 6), (3, "s", 2), (3, "p", 6), (4, "s", 2), (3, "d", 10)]


def shells(z: int) -> list:
    """[(shell number, electrons, the charge they feel)] by Slater's rules."""
    groups, left = {}, z
    for n, kind, room in SHELLS:
        take = min(room, left)
        left -= take
        if take:
            key = (n, "d" if kind == "d" else "sp")
            groups[key] = groups.get(key, 0) + take
    out = []
    for (n, kind), count in sorted(groups.items()):
        hidden = (0.30 if n == 1 else 0.35) * (count - 1)
        for (m, k2), c in groups.items():
            if (m, k2) == (n, kind):
                continue
            if kind == "d":
                hidden += c if m < n or (m == n and k2 == "sp") else 0
            else:
                hidden += 0.85 * c if m == n - 1 else c if m < n - 1 else 0
        out.append((n, count, z - hidden))
    return out


def _sim_atom(place, n, fine, r, draw):
    """Where the electrons are: a random walk that stays longest where the electron most likely is (Metropolis)."""
    groups = shells(place["_"]["z"])
    z = sum(c for _, c, _ in groups)
    dots, expected, got = [], 0.0, 0.0
    each = max(50, n // len(groups))
    for ring, (shell, count, charge) in enumerate(groups):
        eff = 3.7 if shell == 4 else shell        # Slater's number for the fourth shell
        zeta = charge / eff
        reach = 1.6 * eff / zeta
        x = y = w = eff / zeta / 1.8
        far = math.sqrt(x * x + y * y + w * w)
        near = 0.0
        every = max(1, each // max(1, DRAWN * 4 * count // z))
        for t in range(-200, each):
            a, b, c = x + reach * (2 * r.random() - 1), y + reach * (2 * r.random() - 1), w + reach * (2 * r.random() - 1)
            f2 = math.sqrt(a * a + b * b + c * c)
            if r.random() < (f2 / far) ** (2 * eff - 2) * math.exp(max(-700.0, min(700.0, -2 * zeta * (f2 - far)))):
                x, y, w, far = a, b, c, f2
            if t >= 0:
                near += 1 / far
                if draw and t % every == 0:
                    dots.append([x, y, w, ring])
        expected += count * -0.5 * zeta ** 2 * 27.2114
        got += count * -0.5 * charge * (near / each) * 27.2114
    size = sorted(math.dist(d[:3], (0, 0, 0)) for d in dots)[int(0.97 * len(dots))] if dots else 1
    frame = [[int(max(-9999, min(9999, 1000 * c / size))) for c in d[:3]] + [d[3]] for d in dots]
    return {"frames": [frame] if draw else None, "check": ("energy of the electrons in eV (Slater's formula)", expected, got, abs(got / expected - 1)),
            "metric": got, "shows": f"{each * len(groups):,} looks at where the {z} electron{'s' * (z > 1)} could be. Each colour is a shell."}


def _sim_nucleon(place, n, fine, r, draw):
    """Three light quarks at nearly the speed of light on strings that never let go. A toy: real ones need quantum mechanics."""
    string, light = 0.45, 0.0035                  # GeV per fm between each pair, GeV
    whole = 0.93827 if place["kind"] == "proton" else 0.93957
    x = [[0.2 * c for c in _ball(r)] for _ in range(3)]
    p = [[_normal(r) for _ in range(3)] for _ in range(3)]
    for d in (0, 1, 2):
        mx, mp = sum(q[d] for q in x) / 3, sum(q[d] for q in p) / 3
        for i in range(3):
            x[i][d] -= mx
            p[i][d] -= mp
    soft2 = 0.02 ** 2

    def force(x):
        a = [[0.0] * 3 for _ in range(3)]
        pot = 0.0
        for i, j in ((0, 1), (0, 2), (1, 2)):
            dd = [x[j][d] - x[i][d] for d in (0, 1, 2)]
            far = math.sqrt(dd[0] ** 2 + dd[1] ** 2 + dd[2] ** 2 + soft2)
            pot += string * far
            for d in (0, 1, 2):
                a[i][d] += string * dd[d] / far
                a[j][d] -= string * dd[d] / far
        return a, pot
    move = lambda k=1.0: sum(math.sqrt(k * k * sum(c * c for c in q) + light * light) for q in p)     # noqa: E731
    a, pot = force(x)
    lo, hi = 0.0, 10.0                            # as fast as they must go for the whole to weigh what it weighs
    for _ in range(60):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if move(mid) + pot < whole else (lo, mid)
    p = [[c * lo for c in q] for q in p]
    dt = 0.01 / 2 ** fine
    steps, keep, spread, worst = n * 10 * 2 ** fine, [] if draw else None, 0.0, 0.0
    every = 6 * 2 ** fine
    for s in range(steps):
        for i in range(3):
            for d in (0, 1, 2):
                p[i][d] += 0.5 * dt * a[i][d]
            e = math.sqrt(p[i][0] ** 2 + p[i][1] ** 2 + p[i][2] ** 2 + light * light)
            for d in (0, 1, 2):
                x[i][d] += dt * p[i][d] / e
        a, pot = force(x)
        for i in range(3):
            for d in (0, 1, 2):
                p[i][d] += 0.5 * dt * a[i][d]
        spread += _rms(x)
        if s % 16 == 0:
            worst = max(worst, move() + pot - whole, key=abs)
        if draw and s % every == 0 and len(keep) < 160:
            _frames(keep, x, 0.8)
    return {"frames": keep, "trail": True, "check": ("mass of the whole in GeV", whole, whole + worst, abs(worst) / whole), "metric": spread / steps,
            "shows": f"Quarks inside a {place['kind']}. They weigh about 1% of it; the rest is their motion and the pull between them. A simplified picture."}


def _sim_electron(place, n, fine, r, draw):
    """An electron let go in empty space: a wave that spreads (Schroedinger's equation on n points)."""
    wide, span = 40.0, 3.0
    dx = wide / n
    steps = max(4, math.ceil(span / (0.4 * dx * dx)))
    dt = span / steps
    xs = [(i + 0.5) * dx - wide / 2 for i in range(n)]
    re_, im = [], []
    for q in xs:                                  # width 1, moving right; the imaginary part is kept half a step ahead
        s = complex(1, dt / 4)
        z = (1 / s) ** 0.5 * 2.718281828459045 ** (-(q + 3) ** 2 / (4 * s) + 1j * 1.5 * (q + 3) - 0.5j * 1.5 ** 2 * dt / 2)
        re_.append((2.718281828459045 ** (-(q + 3) ** 2 / 4 + 1j * 1.5 * (q + 3))).real)
        im.append(z.imag)
    c = 0.5 * dt / (dx * dx)
    keep = [] if draw else None
    every, pick = max(1, steps // FRAMES), [int(i * n / min(n, 240)) for i in range(min(n, 240))]
    for s in range(steps):
        if draw and s % every == 0:
            keep.append([[int(1000 * xs[i] / 12), int(1500 * (re_[i] ** 2 + im[i] ** 2) / math.sqrt(2 * math.pi)), 0] for i in pick])
        last = im
        re_ = [re_[0]] + [re_[i] - c * (im[i + 1] - 2 * im[i] + im[i - 1]) for i in range(1, n - 1)] + [re_[-1]]
        im = [im[0]] + [im[i] + c * (re_[i + 1] - 2 * re_[i] + re_[i - 1]) for i in range(1, n - 1)] + [im[-1]]
    chance = [re_[i] ** 2 + im[i] * last[i] for i in range(n)]
    total = sum(chance)
    mean = sum(q * w for q, w in zip(xs, chance)) / total
    got = math.sqrt(sum((q - mean) ** 2 * w for q, w in zip(xs, chance)) / total)
    exact = math.sqrt(1 + (span / 2) ** 2)
    return {"frames": keep, "wave": True, "check": ("how wide the wave gets (exact formula)", exact, got, abs(got / exact - 1)), "metric": got,
            "shows": f"The chance of finding a free electron, worked out on {n:,} points. It starts as a tight lump and spreads by itself."}


# kind: (simulation, dots at level 1, what a dot is, how many there really are, cost of n dots, allowed error at level 1)
def _pairs(steps):
    return lambda n, place: n * n / 2 * steps


SIMS = {
    "universe": (_sim_universe, 32, "galaxies", lambda p: GALAXIES, _pairs(60), 0.08),
    "galaxy": (_sim_galaxy, 32, "stars", lambda p: int(p["count"]), _pairs(150), 0.02),
    "star": (_sim_star, 16, "small bodies", lambda p: OORT, lambda n, p: n * (len(p["_"]["worlds"])) * 360 * 1.5, 0.01),
    "world": (_sim_world, 27, "molecules", lambda p: int(p["count"]), lambda n, p: n * n / 2 * 200 * 0.6, 0.02),
    "molecule": (_sim_molecule, 8, "molecules", lambda p: _count_molecules(p["_"]["w"]),
                 lambda n, p: (n * len(MOLECULES[p["_"]["f"]][1])) ** 2 / 2 * 250 * 0.6, 0.05),
    "atom": (_sim_atom, 10000, "looks", lambda p: None, lambda n, p: n * 2, 0.1),
    "proton": (_sim_nucleon, 64, "moments", lambda p: None, lambda n, p: n * 10 * 12, 0.05),
    "neutron": (_sim_nucleon, 64, "moments", lambda p: None, lambda n, p: n * 10 * 12, 0.05),
    "electron": (_sim_electron, 200, "points", lambda p: None, lambda n, p: n * n * n * 0.0047 * 0.7, 0.05),
}
STEP_FREE = ("atom", "electron")                  # halving the time step means nothing to these


def _sim_place(path: str) -> dict:
    ids = split(path)
    look(path)                                    # a quark that does not exist is refused, not run
    return look(join(ids[:6]))


def top_level(place) -> int:
    """The level at which every real one would be there: the universe's is every galaxy."""
    _, first, _, real, _, _ = SIMS[place["kind"]]
    count = real(place)
    if count is None:
        return MAX_LEVEL
    return max(1, math.ceil(math.log2(max(1, count) / first)) + 1)


def allowed(kind: str, level: int) -> float:
    return SIMS[kind][5] * 0.95 ** (min(level, MAX_LEVEL) - 1)


def allowed_unlike(level: int) -> float:
    """How far a stand-in may be from a run half its size. This is what stops a place: more dots than fit are needed."""
    return 0.2 * 0.95 ** (level - 1)


def simulate(path: str, level: int, fine: int = 0, power: str = "normal", draw: bool = True) -> dict:
    """One run. The same address, level, fineness and power give the same run on every computer."""
    place = _sim_place(path)
    kind = place["kind"]
    sim, first, unit, real, cost, _ = SIMS[kind]
    top = top_level(place)
    level = max(1, min(top, level))
    fine = 0 if kind in STEP_FREE else max(0, min(4, fine))
    count = real(place)
    asked = first * 2 ** (level - 1)
    if count is not None:
        asked = min(asked, count)
    budget = POWER[power] / 2 ** fine
    n = asked
    if cost(n, place) > budget:                   # too hard: the most dots that fit, each standing for more
        lo, hi = 1, 2
        while cost(hi, place) <= budget:
            lo, hi = hi, hi * 2
        while hi - lo > 1:
            mid = (lo + hi) // 2
            lo, hi = (mid, hi) if cost(mid, place) <= budget else (lo, mid)
        n = max(min(first, asked), lo)
    # Every level starts the same, only with more in it. A stand-in is another handful of the same crowd each time.
    seed = (kind, place["path"], level if kind == "atom" or n < asked else "same")
    out = sim(place, n, fine, _rng("run", *seed), draw)
    what, expected, got, error = out["check"]
    limit = allowed(kind, level)
    similar = n < asked
    res = {"path": join(split(path)), "place": place["name"], "kind": kind, "level": level, "top": top, "unit": unit, "power": power, "fine": fine,
           "asked": str(asked), "asked_say": say(asked), "ran": n, "similar": similar,
           "stands_for": say(count / n if count and count / n < 10 ** 15 else count // n) if count else (say(asked / n) if similar else ""),
           "check": {"what": what, "expected": float(f"{expected:.6g}"), "got": float(f"{got:.7g}"),
                     "off_pct": float(f"{100 * error:.3g}"), "allowed_pct": float(f"{100 * limit:.3g}")},
           "exact": math.isfinite(error) and error <= limit, "shows": out["shows"], "alike_pct": None, "alike_needed_pct": None}
    if similar:
        half = sim(place, max(2, n // 2), fine, _rng("run", *seed), False)["metric"]
        if out["metric"]:
            res["alike_pct"] = round(max(0.0, 100 * (1 - abs(half / out["metric"] - 1))), 2)
            res["alike_needed_pct"] = round(100 * (1 - allowed_unlike(level)), 2)
    res["passed"] = res["exact"] and (not similar or (res["alike_pct"] or 0) >= res["alike_needed_pct"])
    if draw:
        res["frames"] = out["frames"]
        for k in ("big", "per", "kinds", "trail", "wave"):
            if k in out:
                res[k] = out[k]
    return res


# ---- the record: how far each place has got ----------------------------------------------------------------------

def _file(home: Path) -> Path:
    return Path(home) / "reality.json"


def records(home: Path) -> dict:
    try:
        d = json.loads(_file(home).read_text())
    except (OSError, ValueError):
        return {}
    if not isinstance(d, dict):
        return {}
    return {k: v for k, v in d.items() if isinstance(v, dict) and isinstance(v.get("best"), int) and isinstance(v.get("runs"), list)}


def next_level(home: Path, path: str, shared: int = 0) -> tuple:
    """(level, fine) for the next run of a place: one past the hardest that passed, here or on the shared wiki."""
    rec = records(home).get(path, {})
    best = max(rec.get("best", 0), shared)
    return best + 1, rec.get("fine", 0) if isinstance(rec.get("fine", 0), int) else 0


def run(home: Path, path: str, save, level=None, power: str = "normal", shared: int = 0, now: int = 0, draw: bool = True) -> dict:
    """Run a place at its next level (or the one asked for), and remember how it went. ``save(home, name, obj)`` writes."""
    path = join(split(path))
    step, fine = next_level(home, path, shared)
    res = simulate(path, level or step, fine, power, draw)
    all_ = records(home)
    rec = all_.pop(path, {"best": 0, "fine": 0, "runs": []})
    if res["passed"]:
        rec["best"] = max(rec["best"], res["level"])
    elif not res["exact"] and res["kind"] not in STEP_FREE:
        rec["fine"] = min(4, res["fine"] + 1)      # next time in smaller steps, which is more accurate and more work
    rec["name"] = res["place"]
    rec["runs"] = [*rec["runs"], {k: res[k] for k in ("level", "asked_say", "ran", "similar", "alike_pct", "passed", "power")}
                   | {"t": now, "off_pct": res["check"]["off_pct"], "unit": res["unit"], "stands_for": res["stands_for"]}][-KEEP_RUNS:]
    all_[path] = rec                              # newest last; the ones not touched for longest go first
    for old in list(all_)[:-KEEP_PLACES]:
        del all_[old]
    save(home, "reality.json", all_)
    res["best"] = rec["best"]
    res["next"] = next_level(home, path, shared)[0]
    res["at_limit"] = not res["passed"] and (res["exact"] or res["kind"] in STEP_FREE or res["fine"] >= 4)
    return res


# ---- the shared wiki --------------------------------------------------------------------------------------------

def page_name(path: str) -> str:
    """The wiki page of a place. Flat, because pages from other computers are only found at the top level."""
    return "reality-" + (join(split(path)).replace("/", "-") or "universe")


def page(home: Path, path: str) -> dict:
    """A wiki page about a place: what it is, how to get there, and how hard a run of it has passed."""
    here = look(path)
    rec = records(home).get(here["path"], {"best": 0, "runs": []})
    top = top_level(_sim_place(path))
    where = " > ".join([c["name"] for c in here["crumbs"]] + [here["name"]]) if here["path"] else here["name"]
    title = f"Reality: {here['name']}" if here["real"] else f"Reality: {here['name']} ({here['path']})"
    lines = [f"# {title}", "", f"Level {rec['best']} of {top} passed. {here['about']} One place on the shared map of reality, from every galaxy to every particle.", "",
             f"- Address: `{here['path'] or 'universe'}`", f"- Where: {where}",
             f"- This place is {'real and measured' if here['real'] else 'made up from what is typical, the same on every computer'}",
             f"- Hardest run passed: level {rec['best']} of {top}", "", "## What it is", "", "| | |", "|---|---|",
             *[f"| {k} | {v} |" for k, v in here["facts"]]]
    if here["inside"]:
        lines.append(f"| Inside it | {here['count_say']} |")
    if rec["runs"]:
        lines += ["", "## Runs", "", "| Level | Asked for | Ran | Off by | Passed |", "|---|---|---|---|---|"]
        for r in rec["runs"]:
            ran = f"{r['ran']:,}" + (f" standing in for them ({r['alike_pct']}% like a run half the size)" if r["similar"] else "")
            lines.append(f"| {r['level']} | {r['asked_say']} {r['unit']} | {ran} | {r['off_pct']}% | {'yes' if r['passed'] else 'no'} |")
    lines += ["", "Open it: `/reality?path=" + here["path"] + "` in NeuroClaw, or `neuroclaw-atlas reality look " + (here["path"] or "universe") + "`.", ""]
    return {"name": page_name(path), "title": title, "content": "\n".join(lines), "best": rec["best"]}
