import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("worker", Path(__file__).parents[2] / "analysis/worker.py")
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)

class GridResults(unittest.TestCase):
    def test_rejects_empty_or_unordered_beats(self):
        for beats in ([], [1.0], [0.1, 0.5, 0.4], [0.1, float("nan")]):
            with self.assertRaises(ValueError):
                worker.summarize(beats, [], 10.0)

    def test_preserves_real_beat_positions_and_downbeats(self):
        beats = [0.2, 0.7, 1.22, 1.73, 2.23, 2.73]
        result = worker.summarize(beats, [0.2, 2.23], 3.0)
        self.assertEqual(result["beats"], beats)
        self.assertEqual(result["downbeats"], [0.2, 2.23])
        self.assertAlmostEqual(result["bpm"], 120.0, delta=3)
        self.assertEqual(result["offset"], 0.2)
        self.assertIsNone(result["confidence"])

    def test_cache_key_changes_with_model_or_audio(self):
        self.assertNotEqual(worker.cache_key("audio-a", "small0", "weights"), worker.cache_key("audio-a", "final0", "weights"))
        self.assertNotEqual(worker.cache_key("audio-a", "small0", "weights"), worker.cache_key("audio-b", "small0", "weights"))
        self.assertNotEqual(worker.cache_key("audio-a", "small0", "weights"), worker.cache_key("audio-a", "small0", "other-weights"))

if __name__ == "__main__": unittest.main()

class CacheRecovery(unittest.TestCase):
    def test_invalid_cache_roots_are_misses(self):
        import tempfile
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "cache.json"
            for data in ("null", "[]", "1", '"bad"', '{"duration": 3}'):
                path.write_text(data)
                self.assertIsNone(worker.read_cached(path, "audio", "weights", "small"))

    def test_invalid_duration_is_rejected(self):
        for duration in (float("inf"), float("nan"), -1):
            with self.assertRaises(ValueError): worker.summarize([0.2, 0.7], [], duration)
