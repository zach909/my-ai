"""
Wake-sleep island mesh (ported from the phone engine's ``IslandMesh.kt`` into the main code).

A growable, island-structured mesh that learns by growing new neurons instead
of overwriting old ones, and keeps a small model of what it contains (a
"sense of self"). Standard library only; text enters as raw UTF-8 bytes (no
tokenizer, no word list, the Zip Loop rule). See ``wiki/Wake-Sleep-Islands.md``.

- WAKE: ``wake`` reads and routes. It changes no weight; novel experiences wait
  in ``short_term``.
- SLEEP 1: ``sleep`` clusters what is waiting and gives each unfamiliar cluster
  a new island of spare neurons, distilled from those experiences; familiar
  clusters strengthen the island that already knows them. Redundant neurons are
  pruned.
- SLEEP 2: the same call then dreams: it invents cues from its own islands,
  rehearses them, and measures recall on cues it never rehearsed.
- The CORE island (the frozen base) is never trained.
- The SELF island is trained on a map of every other island; ``describe_self``
  reads it back.

Honest scope: a small hyperdimensional analogue of consolidation into spare
mixture-of-experts capacity. Not language-model distillation. Not thread-safe.
"""

import math
import random
import re
from dataclasses import dataclass, field
from enum import Enum
from typing import Dict, List, Optional, Sequence, Tuple

Vec = List[float]

SELF_NEURONS = 2
SELF_TRAIN_STEPS = 8
SELF_TRAIN_GAIN = 8.0
MIN_ISLAND_NEURONS = 2
MAX_ISLAND_NEURONS = 6
# A newborn neuron holds this much of its one vale point (low = plastic); the rest hardens older neurons.
NEWBORN_VALE = 0.5
LEARNING_RATE = 0.05
# A cluster this similar to an existing island strengthens it instead of growing a new one.
FAMILIAR_SIM = 0.42
NOVELTY_MIN = 1.0 - FAMILIAR_SIM
MIN_EXPERIENCE_CHARS = 12
SHORT_TERM_CAP = 32
# Total novelty waiting that makes the mesh want to sleep.
SLEEP_PRESSURE = 3.0
# Experiences this alike are one subject and share an island.
CLUSTER_SIM = 0.55
# Neurons in one island this alike are redundant.
PRUNE_SIM = 0.97
ROUTE_MIN = FAMILIAR_SIM
FORGET_AFTER_CYCLES = 20
DREAM_CUES_PER_ISLAND = 3
DREAM_ROUNDS_MAX = 24
CONTENT_CAP = 2000
_WINDOW = 4
_M32 = 0xFFFFFFFF


class IslandKind(Enum):
    """What an island is for. CORE is the frozen base; SELF models the mesh's own contents."""
    CORE = "core"
    SELF = "self"
    SKILL = "skill"
    MEMORY = "memory"


# ---------------------------------------------------------------- vectors

def normalized(v: Sequence[float]) -> Vec:
    n = max(math.sqrt(sum(x * x for x in v)), 1e-6)
    return [x / n for x in v]


def cosine(a: Sequence[float], b: Sequence[float]) -> float:
    n = min(len(a), len(b))
    dot = sum(a[i] * b[i] for i in range(n))
    na = sum(a[i] * a[i] for i in range(n))
    nb = sum(b[i] * b[i] for i in range(n))
    denom = math.sqrt(na * nb)
    if denom < 1e-8:
        return 0.0
    return max(-1.0, min(1.0, dot / denom))


def bundle(a: Sequence[float], b: Sequence[float], wa: float = 0.5, wb: float = 0.5) -> Vec:
    n = min(len(a), len(b))
    return normalized([a[i] * wa + b[i] * wb for i in range(n)])


def random_vec(dimensions: int, seed: int) -> Vec:
    rng = random.Random(seed)
    return normalized([rng.random() * 2.0 - 1.0 for _ in range(dimensions)])


def centroid_of(states: Sequence[Sequence[float]], dimensions: int) -> Vec:
    acc = [0.0] * dimensions
    for s in states:
        for i in range(min(dimensions, len(s))):
            acc[i] += s[i]
    return normalized(acc)


def _hash(b: bytes, start: int, n: int) -> int:
    """32-bit FNV-style hash of ``b[start:start+n]``, returned as a signed int."""
    x = (0x811C9DC5 ^ ((n * 7919) & _M32)) & _M32
    for i in range(start, start + n):
        x = ((x ^ b[i]) * 16777619) & _M32
    x ^= x >> 15
    x = (x * 0x2C1B3C6D) & _M32
    x ^= x >> 12
    return x


class IslandEncoder:
    """
    The encoder islands use to recognise content. Raw UTF-8 bytes in, no
    tokenizer: every overlapping 4-byte window is hashed to a signed position
    in the vector, with ASCII letters folded to lower case at the byte level.
    Position-independent, so dropping or reordering words barely moves it, and
    unbiased, so unrelated text averages about 0 similarity. 64 dimensions.
    """

    @staticmethod
    def encode(text: str, dimensions: int = 64) -> Vec:
        raw = text.encode("utf-8")
        b = bytes((x + 32) if 65 <= x <= 90 else x for x in raw)
        v = [0.0] * dimensions
        n = min(_WINDOW, len(b))
        for i in range(0, len(b) - n + 1):
            h = _hash(b, i, n)
            v[h % dimensions] += 1.0 if ((h >> 30) & 1) == 0 else -1.0
        return normalized(v)


# ---------------------------------------------------------------- data

@dataclass
class Neuron:
    """One hyper-neuron: a state vector plus its share of the zero-sum vale budget."""
    state: Vec
    vale: float


@dataclass
class Island:
    """
    A group of neurons born for one subject and trained only on that subject's
    content. Training an island never touches another island.
    """
    id: str
    kind: IslandKind
    label: str
    content: str
    born_cycle: int
    born_at_ms: int
    reason: str
    neurons: List[Neuron]
    reinforcements: int = 0
    uses: int = 0
    last_used_cycle: int = 0
    dream_recall: float = -1.0

    def __post_init__(self):
        if self.last_used_cycle == 0:
            self.last_used_cycle = self.born_cycle

    def score(self, v: Sequence[float]) -> float:
        """How well the island recognises ``v``: its best neuron."""
        return max((cosine(v, n.state) for n in self.neurons), default=-1.0)

    def centroid(self, dimensions: int) -> Vec:
        return centroid_of([n.state for n in self.neurons], dimensions)

    @property
    def content_hash(self) -> int:
        return _hash(self.content.encode("utf-8"), 0, len(self.content.encode("utf-8"))) if self.content else 0


@dataclass
class Episode:
    """One short-term experience held while awake until the next sleep consolidates it."""
    cue: Vec
    text: str
    novelty: float
    at_ms: int


@dataclass
class DreamReport:
    cues: int
    recall_before: float
    recall_after: float
    rehearsed: int


@dataclass
class SleepReport:
    cycle: int
    episodes: int
    new_islands: List[str]
    reinforced_islands: List[str]
    neurons_added: int
    neurons_pruned: int
    islands_forgotten: List[str]
    dream: Optional[DreamReport]
    neuron_count: int

    def summary(self) -> str:
        s = (f"Slept at cycle {self.cycle}: consolidated {self.episodes} experience(s) into "
             f"{len(self.new_islands)} new island(s) (+{self.neurons_added} neurons)")
        if self.reinforced_islands:
            s += f", strengthened {len(self.reinforced_islands)}"
        if self.neurons_pruned > 0:
            s += f", pruned {self.neurons_pruned} redundant neuron(s)"
        if self.islands_forgotten:
            s += f", forgot {len(self.islands_forgotten)} unused memory island(s)"
        s += "."
        if self.dream is not None:
            s += (f" Dreamed {self.dream.rehearsed} rehearsals; held-out recall "
                  f"{int(self.dream.recall_before * 100)}% -> {int(self.dream.recall_after * 100)}%.")
        return s + f" Mesh is now {self.neuron_count} neurons."


# ---------------------------------------------------------------- the mesh

class IslandMesh:
    """The growable, island-structured mesh with the wake / sleep learning cycle."""

    def __init__(self, dimensions: int = 64, core_neurons: int = 32,
                 max_neurons: int = 256, dream_seed: int = 7):
        self.dimensions = dimensions
        self.max_neurons = max_neurons
        self._dream_seed = dream_seed
        self.islands: Dict[str, Island] = {}
        self.short_term: List[Episode] = []
        self.life_log: List[SleepReport] = []
        self.sleeps = 0
        self._clock = 0
        self._forgotten_since_sleep: List[str] = []

        self.islands["core"] = Island(
            id="core", kind=IslandKind.CORE, label="Core mesh (frozen)", content="",
            born_cycle=0, born_at_ms=0, reason="pretrained base",
            neurons=[Neuron(random_vec(dimensions, 1000 + i * 37), 1.0) for i in range(core_neurons)],
        )
        self_seed = IslandEncoder.encode("self identity what I am and what I have learned", dimensions)
        self.islands["self"] = Island(
            id="self", kind=IslandKind.SELF, label="Self", content="",
            born_cycle=0, born_at_ms=0, reason="self-model",
            neurons=[Neuron(bundle(self_seed, random_vec(dimensions, 5000 + k), 0.9, 0.1), 1.0)
                     for k in range(SELF_NEURONS)],
        )

    # -- views

    @property
    def neurons(self) -> List[Neuron]:
        return [n for isl in self.islands.values() for n in isl.neurons]

    @property
    def neuron_count(self) -> int:
        return sum(len(i.neurons) for i in self.islands.values())

    @property
    def vale_total(self) -> float:
        """One vale point per neuron, always."""
        return float(self.neuron_count)

    @property
    def core(self) -> Island:
        return self.islands["core"]

    def learned(self) -> List[Island]:
        return [i for i in self.islands.values() if i.kind in (IslandKind.SKILL, IslandKind.MEMORY)]

    @property
    def pressure(self) -> float:
        return sum(e.novelty for e in self.short_term)

    def should_sleep(self) -> bool:
        return self.pressure >= SLEEP_PRESSURE

    def encode(self, text: str) -> Vec:
        return IslandEncoder.encode(text, self.dimensions)

    def novelty(self, v: Sequence[float]) -> float:
        """How unfamiliar ``v`` is to everything learned so far (1 = nothing resembles it)."""
        return 1.0 - max((i.score(v) for i in self.learned()), default=0.0)

    def route(self, v: Sequence[float], k: int = 2) -> List[Tuple[Island, float]]:
        """The learned islands that recognise ``v``, best first. Read-only."""
        scored = [(i, i.score(v)) for i in self.learned()]
        scored = [p for p in scored if p[1] >= ROUTE_MIN]
        scored.sort(key=lambda p: p[1], reverse=True)
        return scored[:k]

    def _best(self, v: Sequence[float]) -> Optional[Island]:
        learned = self.learned()
        return max(learned, key=lambda i: i.score(v)) if learned else None

    # -- restore

    def restore_island(self, island: Island) -> bool:
        """Re-add a saved island as it was. Never replaces one already here."""
        if island.kind in (IslandKind.CORE, IslandKind.SELF):
            return False
        if island.id in self.islands or self.neuron_count + len(island.neurons) > self.max_neurons:
            return False
        self.islands[island.id] = island
        return True

    def restore_history(self, sleep_count: int, last: Optional[SleepReport]) -> None:
        self.sleeps = max(self.sleeps, sleep_count)
        if last is not None and not self.life_log:
            self.life_log.append(last)

    # -- WAKE

    def wake(self, text: str, cycle: int, now_ms: int) -> List[Tuple[Island, float]]:
        """Route the message and remember it for sleep if new. Changes no neuron and no vale."""
        self._clock = cycle
        v = self.encode(text)
        routed = self.route(v)
        for island, _ in routed:
            island.uses += 1
            island.last_used_cycle = cycle
        clean = text.strip()
        nov = self.novelty(v)
        if (len(clean) >= MIN_EXPERIENCE_CHARS and nov >= NOVELTY_MIN
                and not any(e.text == clean for e in self.short_term)):
            if len(self.short_term) >= SHORT_TERM_CAP:
                self.short_term.pop(0)
            self.short_term.append(Episode(v, clean, nov, now_ms))
        return routed

    # -- explicit teaching

    def learn_now(self, id: str, kind: IslandKind, label: str, teachers: Sequence[str],
                  reason: str, cycle: int, now_ms: int) -> Optional[Island]:
        """
        Deliberate teaching (a skill, a correction): grow an island now. An id
        already known with identical content is left alone; with changed
        content it is retrained. None only when the mesh is full.
        """
        self._clock = max(self._clock, cycle)
        texts: List[str] = []
        for t in teachers:
            t = t.strip()
            if t and t not in texts:
                texts.append(t)
        if not texts:
            return None
        content = "\n".join(texts)[:CONTENT_CAP]
        existing = self.islands.get(id)
        if existing is not None:
            if existing.content != content:
                existing.content = content
                self._distill(existing, [self.encode(t) for t in texts], rounds=2, gain=4.0)
                existing.reinforcements += 1
            return existing
        return self._grow(id, kind, label, content, [self.encode(t) for t in texts], reason, cycle, now_ms)

    # -- SLEEP

    def sleep(self, cycle: int, now_ms: int, dream: bool = True) -> SleepReport:
        """Consolidate short-term experience into islands, prune, dream, refresh the self-model."""
        self._clock = max(self._clock, cycle)
        episodes = list(self.short_term)
        self.short_term.clear()
        new_ids: List[str] = []
        reinforced: List[str] = []
        touched: List[Island] = []
        added = 0

        for group in self._cluster(episodes):
            cues = [e.cue for e in group]
            centroid = centroid_of(cues, self.dimensions)
            learned = self.learned()
            nearest = max(learned, key=lambda i: i.score(centroid)) if learned else None
            if nearest is not None and nearest.score(centroid) >= FAMILIAR_SIM:
                self._distill(nearest, cues, rounds=2, gain=3.0)
                nearest.reinforcements += 1
                self._note(reinforced, nearest.label)
                self._note(touched, nearest)
                continue
            distinct = self._distinct(group)
            island = self._grow(
                id=self._unique_id("mem:%08x" % _hash(distinct[0].text.encode("utf-8"), 0,
                                                    len(distinct[0].text.encode("utf-8")))),
                kind=IslandKind.MEMORY,
                label=distinct[0].text[:40],
                content="\n".join(e.text for e in distinct)[:CONTENT_CAP],
                teachers=[e.cue for e in distinct],
                reason=f"slept on {len(group)} novel experience(s), novelty {max(e.novelty for e in group):.2f}",
                cycle=cycle, now_ms=now_ms)
            if island is not None:
                new_ids.append(island.label)
                added += len(island.neurons)
                self._note(touched, island)
            elif nearest is not None:
                self._distill(nearest, cues, rounds=1, gain=2.0)
                nearest.reinforcements += 1
                self._note(reinforced, nearest.label)
                self._note(touched, nearest)

        pruned = sum(self._prune(i) for i in touched)
        self.rebalance()
        dream_report = self._dream() if dream and self.learned() else None
        self.refresh_self()
        self.sleeps += 1

        report = SleepReport(
            cycle=cycle, episodes=len(episodes), new_islands=new_ids, reinforced_islands=reinforced,
            neurons_added=added, neurons_pruned=pruned,
            islands_forgotten=list(self._forgotten_since_sleep), dream=dream_report,
            neuron_count=self.neuron_count)
        self._forgotten_since_sleep.clear()
        self.life_log.append(report)
        if len(self.life_log) > 50:
            self.life_log.pop(0)
        return report

    @staticmethod
    def _note(lst: list, item) -> None:
        if item not in lst:
            lst.append(item)

    def _cluster(self, episodes: Sequence[Episode]) -> List[List[Episode]]:
        groups: List[List[Episode]] = []
        centroids: List[Vec] = []
        for ep in episodes:
            idx = next((i for i, c in enumerate(centroids) if cosine(c, ep.cue) >= CLUSTER_SIM), None)
            if idx is None:
                groups.append([ep])
                centroids.append(ep.cue)
            else:
                groups[idx].append(ep)
                centroids[idx] = centroid_of([e.cue for e in groups[idx]], self.dimensions)
        return groups

    @staticmethod
    def _distinct(group: Sequence[Episode]) -> List[Episode]:
        keep: List[Episode] = []
        for ep in group:
            if not any(cosine(k.cue, ep.cue) >= 0.95 for k in keep):
                keep.append(ep)
        return keep

    # -- growth, training, pruning

    def _unique_id(self, base: str) -> str:
        if base not in self.islands:
            return base
        n = 2
        while f"{base}#{n}" in self.islands:
            n += 1
        return f"{base}#{n}"

    def _ensure_room(self, n: int) -> bool:
        """Free room by forgetting memory islands nobody has used for a while. Skills, core and self never."""
        while self.neuron_count + n > self.max_neurons:
            stale = [i for i in self.learned()
                     if i.kind == IslandKind.MEMORY and self._clock - i.last_used_cycle >= FORGET_AFTER_CYCLES]
            if not stale:
                return False
            weakest = min(stale, key=lambda i: (i.uses + i.reinforcements, i.last_used_cycle))
            del self.islands[weakest.id]
            self._forgotten_since_sleep.append(weakest.label)
        return True

    def _grow(self, id: str, kind: IslandKind, label: str, content: str, teachers: Sequence[Vec],
              reason: str, cycle: int, now_ms: int) -> Optional[Island]:
        """Spare experts: new neurons born from the teachers' centroid, then distilled from the teachers."""
        n = max(MIN_ISLAND_NEURONS, min(MAX_ISLAND_NEURONS, len(teachers)))
        if not self._ensure_room(n):
            return None
        # Mint: each newborn brings one vale point; it keeps NEWBORN_VALE and the rest hardens the old mesh.
        old = self.neurons
        old_sum = sum(x.vale for x in old)
        spare = (1.0 - NEWBORN_VALE) * n
        if old_sum > 0:
            for x in old:
                x.vale += spare * x.vale / old_sum
        base = centroid_of(teachers, self.dimensions)
        seed = _hash(content.encode("utf-8"), 0, len(content.encode("utf-8"))) * 31 if content else 0
        born = [Neuron(bundle(base, random_vec(self.dimensions, seed + k), 0.85, 0.15), NEWBORN_VALE)
                for k in range(n)]
        island = Island(id, kind, label, content, cycle, now_ms, reason, born)
        self.islands[id] = island
        self._distill(island, teachers, rounds=3, gain=6.0)
        self.rebalance()
        return island

    @staticmethod
    def _pull(n: Neuron, target: Sequence[float], gain: float) -> None:
        plasticity = max(0.005, min(0.08, LEARNING_RATE / (0.5 + n.vale)))
        w = max(0.0, min(0.9, plasticity * gain))
        n.state = bundle(n.state, target, 1.0 - w, w)

    def _distill(self, island: Island, teachers: Sequence[Vec], rounds: int, gain: float) -> None:
        """Train ONLY this island's neurons: each specialises on one teacher, lightly tied to the centroid."""
        if not teachers:
            return
        centroid = centroid_of(teachers, self.dimensions)
        for _ in range(rounds):
            for k, neuron in enumerate(island.neurons):
                self._pull(neuron, teachers[k % len(teachers)], gain)
                self._pull(neuron, centroid, gain * 0.3)

    @staticmethod
    def _prune(island: Island) -> int:
        """Synaptic pruning: drop neurons that duplicate a sibling, keeping at least MIN_ISLAND_NEURONS."""
        removed = 0
        i = len(island.neurons) - 1
        while i >= 0 and len(island.neurons) > MIN_ISLAND_NEURONS:
            n = island.neurons[i]
            if any(j != i and cosine(n.state, o.state) >= PRUNE_SIM for j, o in enumerate(island.neurons)):
                del island.neurons[i]
                removed += 1
            i -= 1
        return removed

    def rebalance(self) -> None:
        """Keep the invariant: vale sums to exactly one point per neuron."""
        alln = self.neurons
        total = sum(n.vale for n in alln)
        if total <= 0:
            return
        scale = len(alln) / total
        for n in alln:
            n.vale *= scale

    def redistribute_vale(self, winner: Neuron, delta: float) -> None:
        """Zero-sum transfer on use: the winner gains stability, everyone else gives a little."""
        alln = self.neurons
        share = delta / max(1, len(alln) - 1)
        for n in alln:
            n.vale = min(n.vale + delta, 4.0) if n is winner else max(n.vale - share, 0.1)
        self.rebalance()

    # -- DREAM

    @staticmethod
    def _synth_cue(content: str, rng: random.Random) -> str:
        """A cue invented from an island's own content: a slice, word-dropout, question form, or shuffled slice."""
        words = [w for w in re.split(r"\s+", content) if w.strip()]
        if len(words) < 4:
            s = content.strip()
            if len(s) < 6:
                return s
            ln = max(4, len(s) // 2)
            start = rng.randint(0, len(s) - ln)
            return s[start:start + ln]
        win = max(2, math.ceil(len(words) * 0.5))
        start = rng.randint(0, len(words) - win)
        piece = words[start:start + win]
        mode = rng.randrange(4)
        if mode == 0:
            return " ".join(piece)
        if mode == 1:
            kept = [w for w in words if rng.random() > 0.3] or piece
            return " ".join(kept)
        if mode == 2:
            return "what is " + " ".join(piece)
        shuffled = list(piece)
        rng.shuffle(shuffled)
        return " ".join(shuffled)

    def _probe(self, seed: int) -> Tuple[float, Dict[str, float]]:
        """Share of fixed synthetic cues that route back to the island they were invented from."""
        rng = random.Random(seed)
        hits = total = 0
        per: Dict[str, float] = {}
        for island in self.learned():
            h = 0
            for _ in range(DREAM_CUES_PER_ISLAND):
                if self._best(self.encode(self._synth_cue(island.content, rng))) is island:
                    h += 1
            per[island.id] = h / DREAM_CUES_PER_ISLAND
            hits += h
            total += DREAM_CUES_PER_ISLAND
        return (hits / total if total else 0.0), per

    def _dream(self) -> DreamReport:
        """
        Pick islands at random, invent cues, practise recalling the right
        island. A correct route gets a light nudge; a wrong one pulls its own
        island harder. Only the island being practised changes. Recall is
        measured on a separate fixed set of cues the practice never used.
        """
        probe_seed = self._dream_seed * 1_000_003 + self.sleeps
        train_seed = probe_seed + 17
        before, _ = self._probe(probe_seed)
        learned = self.learned()
        rng = random.Random(train_seed)
        rounds = min(DREAM_ROUNDS_MAX, DREAM_CUES_PER_ISLAND * len(learned))
        for _ in range(rounds):
            target = learned[rng.randrange(len(learned))]
            v = self.encode(self._synth_cue(target.content, rng))
            gain = 1.0 if self._best(v) is target else 3.0
            neuron = max(target.neurons, key=lambda n: cosine(v, n.state), default=None)
            if neuron is not None:
                self._pull(neuron, v, gain)
        after, per = self._probe(probe_seed)
        for island in learned:
            if island.id in per:
                island.dream_recall = per[island.id]
        return DreamReport(len(learned) * DREAM_CUES_PER_ISLAND, before, after, rounds)

    # -- SELF

    def _contents_map(self) -> Vec:
        acc = [0.0] * self.dimensions
        for island in self.learned():
            w = 1.0 + math.log(1.0 + island.reinforcements + island.uses)
            c = island.centroid(self.dimensions)
            for i in range(self.dimensions):
                acc[i] += w * c[i]
        return normalized(acc)

    def refresh_self(self) -> None:
        """Train the self neurons on a map of everything learned, weighted by use and consolidation."""
        me = self.islands.get("self")
        learned = self.learned()
        if me is None or not learned:
            return
        contents = self._contents_map()
        newest = sorted(learned, key=lambda i: i.born_cycle, reverse=True)[:3]
        recent = centroid_of([i.centroid(self.dimensions) for i in newest], self.dimensions)
        for _ in range(SELF_TRAIN_STEPS):
            self._pull(me.neurons[0], contents, SELF_TRAIN_GAIN)
            self._pull(me.neurons[1 % len(me.neurons)], recent, SELF_TRAIN_GAIN)

    def self_accuracy(self) -> float:
        """How closely the self neurons match the real contents (1 = the self-model is up to date)."""
        me = self.islands.get("self")
        if me is None:
            return 0.0
        if not self.learned():
            return 1.0
        return max(0.0, min(1.0, cosine(self._contents_map(), me.neurons[0].state)))

    def describe_self(self, avg_surprise: float = 0.0) -> str:
        """The mesh reading its own state back. A readout, not a claim to be aware."""
        learned = self.learned()
        skills = sum(1 for i in learned if i.kind == IslandKind.SKILL)
        memories = sum(1 for i in learned if i.kind == IslandKind.MEMORY)
        out = (f"I have {self.neuron_count} neurons in {len(self.islands)} islands: "
               f"{len(self.core.neurons)} frozen base neurons that learning never touches, "
               f"{skills} skill island(s), {memories} memory island(s) and my self island. ")
        if not learned:
            out += "I have not grown anything yet; everything I know is the pretrained base. "
        else:
            newest = max(learned, key=lambda i: i.born_cycle)
            oldest = min(learned, key=lambda i: i.born_cycle)
            favourite = max(learned, key=lambda i: i.uses)
            out += f'Newest: "{newest.label}" (cycle {newest.born_cycle}, {newest.reason}). '
            if oldest is not newest:
                out += f'Oldest: "{oldest.label}" (cycle {oldest.born_cycle}). '
            if favourite.uses > 0:
                out += f'I reach for "{favourite.label}" most ({favourite.uses} uses). '
        out += (self.life_log[-1].summary() + " ") if self.life_log else "I have not slept yet. "
        out += (f"{len(self.short_term)} new experience(s) are waiting for sleep "
                f"(pressure {self.pressure:.1f}/{SLEEP_PRESSURE}). ")
        out += (f"Average surprise {avg_surprise:.2f}; my self-model is "
                f"{int(self.self_accuracy() * 100)}% up to date with what I contain. ")
        return out + "This is a readout of my own state, not a claim to be aware."

    # -- persistence (plain dicts, JSON-safe)

    def save_state(self) -> Dict:
        """Learned islands and sleep history. Short-term experiences are not saved, like a context window."""
        return {
            "format": "island-mesh-v1",
            "dimensions": self.dimensions,
            "sleeps": self.sleeps,
            "islands": [
                {"id": i.id, "kind": i.kind.value, "label": i.label, "content": i.content,
                 "born_cycle": i.born_cycle, "born_at_ms": i.born_at_ms, "reason": i.reason,
                 "reinforcements": i.reinforcements, "uses": i.uses,
                 "last_used_cycle": i.last_used_cycle, "dream_recall": i.dream_recall,
                 "neurons": [{"state": n.state, "vale": n.vale} for n in i.neurons]}
                for i in self.learned()
            ],
            "last_sleep": None if not self.life_log else {
                "cycle": self.life_log[-1].cycle, "episodes": self.life_log[-1].episodes,
                "new_islands": self.life_log[-1].new_islands,
                "reinforced_islands": self.life_log[-1].reinforced_islands,
                "neurons_added": self.life_log[-1].neurons_added,
                "neurons_pruned": self.life_log[-1].neurons_pruned,
                "islands_forgotten": self.life_log[-1].islands_forgotten,
                "neuron_count": self.life_log[-1].neuron_count,
            },
        }

    def load_state(self, state: Dict) -> int:
        """Add the saved islands this mesh doesn't have (never replaces one). Returns how many were added."""
        if state.get("dimensions") != self.dimensions:
            raise ValueError("Dimension count mismatch")
        added = 0
        for d in state.get("islands", []):
            island = Island(
                id=d["id"], kind=IslandKind(d["kind"]), label=d["label"], content=d["content"],
                born_cycle=d["born_cycle"], born_at_ms=d["born_at_ms"], reason=d["reason"],
                neurons=[Neuron(list(n["state"]), float(n["vale"])) for n in d["neurons"]],
                reinforcements=d.get("reinforcements", 0), uses=d.get("uses", 0),
                last_used_cycle=d.get("last_used_cycle", d["born_cycle"]),
                dream_recall=d.get("dream_recall", -1.0))
            if self.restore_island(island):
                added += 1
        last = state.get("last_sleep")
        self.restore_history(state.get("sleeps", 0), None if not last else SleepReport(
            cycle=last["cycle"], episodes=last["episodes"], new_islands=last["new_islands"],
            reinforced_islands=last["reinforced_islands"], neurons_added=last["neurons_added"],
            neurons_pruned=last["neurons_pruned"], islands_forgotten=last["islands_forgotten"],
            dream=None, neuron_count=last["neuron_count"]))
        self.rebalance()
        return added
