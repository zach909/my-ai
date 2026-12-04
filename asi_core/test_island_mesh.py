"""Tests for the wake-sleep island mesh (ported from the phone engine's checks)."""

import json
import unittest

from asi_core.island_mesh import (
    FAMILIAR_SIM, IslandEncoder, IslandKind, IslandMesh, cosine,
)

TOPICS = [
    "The Schwarzschild radius of a black hole grows linearly with its mass",
    "Grover search finds a marked item among N in about root N iterations",
    "Photosynthesis in the chloroplast converts light and water into sugar",
    "A thin lens focuses parallel rays at a distance of one focal length",
    "Molar mass is the sum of the atomic masses of every atom in the molecule",
    "Binary addition carries a one into the next column when two ones meet",
]


def wake_all(m, texts, cycle0=1):
    for i, t in enumerate(texts):
        m.wake(t, cycle0 + i, 1000 + i)


def snapshot(island):
    return [list(n.state) for n in island.neurons]


class TestEncoder(unittest.TestCase):
    def test_unrelated_text_is_near_zero_and_edits_stay_close(self):
        e = IslandEncoder.encode
        sims = [cosine(e(TOPICS[i]), e(TOPICS[j])) for i in range(6) for j in range(i + 1, 6)]
        self.assertLess(sum(sims) / len(sims), 0.1)
        full = TOPICS[0]
        less = " ".join(full.split()[2:-2])
        self.assertGreater(cosine(e(full), e(less)), 0.6)
        self.assertAlmostEqual(cosine(e("ABC defg hijk"), e("abc defg hijk")), 1.0, places=5)


class TestIslandMesh(unittest.TestCase):
    def test_starts_as_frozen_core_plus_self(self):
        m = IslandMesh()
        self.assertEqual(m.neuron_count, 34)
        self.assertEqual(m.vale_total, 34.0)
        self.assertEqual(m.learned(), [])

    def test_wake_changes_no_weights(self):
        m = IslandMesh()
        before = [(list(n.state), n.vale) for n in m.neurons]
        wake_all(m, TOPICS[:3])
        self.assertEqual(before, [(list(n.state), n.vale) for n in m.neurons])
        self.assertEqual(len(m.short_term), 3)

    def test_short_and_duplicate_experiences_are_not_kept(self):
        m = IslandMesh()
        m.wake("hi", 1, 0)
        m.wake(TOPICS[0], 2, 0)
        m.wake(TOPICS[0], 3, 0)
        self.assertEqual(len(m.short_term), 1)

    def test_sleep_pressure(self):
        m = IslandMesh()
        wake_all(m, TOPICS[:1])
        self.assertFalse(m.should_sleep())
        wake_all(m, TOPICS[1:4], cycle0=2)
        self.assertTrue(m.should_sleep())

    def test_sleep_grows_one_island_per_fact_and_recalls_them(self):
        m = IslandMesh()
        wake_all(m, TOPICS)
        report = m.sleep(10, 5000)
        self.assertEqual(len(m.learned()), 6)
        self.assertEqual(len(report.new_islands), 6)
        for t in TOPICS:
            routed = m.route(m.encode(t))
            self.assertTrue(routed)
            self.assertIn(t[:40], routed[0][0].label)

    def test_vale_is_one_point_per_neuron(self):
        m = IslandMesh()
        wake_all(m, TOPICS)
        m.sleep(10, 5000)
        self.assertAlmostEqual(sum(n.vale for n in m.neurons), m.vale_total, places=3)
        m.redistribute_vale(m.neurons[3], 0.2)
        self.assertAlmostEqual(sum(n.vale for n in m.neurons), m.vale_total, places=3)

    def test_core_is_never_trained_and_islands_are_isolated(self):
        m = IslandMesh()
        core = snapshot(m.core)
        wake_all(m, TOPICS[:3])
        m.sleep(5, 100)
        self.assertEqual(core, snapshot(m.core))
        first = m.learned()[0]
        first_before = snapshot(first)
        m.learn_now("skill:x", IslandKind.SKILL, "X", ["Quaternions rotate vectors in three dimensions"], "taught", 6, 200)
        self.assertEqual(first_before, snapshot(first))

    def test_relearning_same_content_is_a_no_op_and_changed_content_retrains(self):
        m = IslandMesh()
        isl = m.learn_now("s", IslandKind.SKILL, "S", ["Alpha beta gamma delta epsilon"], "t", 1, 0)
        before = snapshot(isl)
        m.learn_now("s", IslandKind.SKILL, "S", ["Alpha beta gamma delta epsilon"], "t", 2, 0)
        self.assertEqual(before, snapshot(isl))
        self.assertEqual(isl.reinforcements, 0)
        m.learn_now("s", IslandKind.SKILL, "S", ["Completely different words about tides"], "t", 3, 0)
        self.assertNotEqual(before, snapshot(isl))
        self.assertEqual(isl.reinforcements, 1)

    def test_familiar_experience_is_reinforced_not_regrown(self):
        m = IslandMesh()
        wake_all(m, TOPICS[:1])
        m.sleep(2, 0)
        count = len(m.learned())
        again = " ".join(TOPICS[0].split()[:-2]) + " precisely"
        m.wake(again, 3, 0)
        self.assertEqual(m.short_term, [])  # familiar: not buffered
        self.assertEqual(count, len(m.learned()))

    def test_cap_forgets_old_memories_but_never_skills(self):
        m = IslandMesh(max_neurons=44)
        m.learn_now("keep", IslandKind.SKILL, "keep", ["Keep this skill forever and ever"], "t", 1, 0)
        wake_all(m, TOPICS)
        m.sleep(2, 0)
        wake_all(m, ["Wholly new subject about glacier movement and ice", "Another new subject about volcano eruption columns"], cycle0=40)
        m.sleep(60, 0)
        self.assertIn("keep", m.islands)
        self.assertLessEqual(m.neuron_count, 44)

    def test_full_mesh_with_nothing_forgettable_refuses_to_grow(self):
        m = IslandMesh(max_neurons=34)
        self.assertIsNone(m.learn_now("a", IslandKind.SKILL, "a", ["some skill text here"], "t", 1, 0))

    def test_dreaming_is_deterministic_and_touches_only_learned_islands(self):
        def run():
            m = IslandMesh()
            wake_all(m, TOPICS)
            return m, m.sleep(10, 0)
        (m1, r1), (m2, r2) = run(), run()
        self.assertEqual(r1.dream.recall_after, r2.dream.recall_after)
        self.assertEqual(snapshot(m1.core), snapshot(m2.core))
        self.assertGreaterEqual(r1.dream.recall_after, 0.0)

    def test_self_description(self):
        m = IslandMesh()
        self.assertIn("not grown anything", m.describe_self())
        wake_all(m, TOPICS)
        m.sleep(10, 0)
        text = m.describe_self(0.3)
        self.assertIn("6 memory island(s)", text)
        self.assertIn("not a claim to be aware", text)
        self.assertGreater(m.self_accuracy(), 0.8)

    def test_save_and_load_keep_islands_and_history_without_replacing(self):
        m = IslandMesh()
        wake_all(m, TOPICS[:3])
        m.sleep(5, 0)
        state = json.loads(json.dumps(m.save_state()))
        fresh = IslandMesh()
        self.assertEqual(fresh.load_state(state), 3)
        self.assertEqual(fresh.sleeps, 1)
        self.assertEqual(fresh.load_state(state), 0)  # twice changes nothing
        self.assertEqual(fresh.neuron_count, m.neuron_count)
        with self.assertRaises(ValueError):
            IslandMesh(dimensions=32).load_state(state)


if __name__ == "__main__":
    unittest.main()
