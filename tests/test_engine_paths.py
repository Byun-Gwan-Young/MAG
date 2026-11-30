"""C-19-15 (DM-128 ①, PM condition ①) : the 20 modules moved into engine/ are imported from engine/ and nowhere else.

A module of the same name earlier on the path (a stray copy at the repository root, an installed package) would be
imported in its place without an error ; these tests fail on that. They also hold the path-move table to the frozen
record and the protected-file lists, and check that the .pth line does nothing outside a checkout (rollback to a
release without engine/).
"""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "engine"))
import install_path  # noqa: E402  (engine/install_path.py : the one place the search path is set and checked)

sys.path.remove(str(ROOT / "engine"))  # the checks below must see the path the .pth line gives, not this one

MOVES = json.loads((ROOT / install_path.PATH_MOVES).read_text(encoding="utf-8"))["moves"]


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


class EnginePathTests(unittest.TestCase):
    def test_every_moved_module_is_imported_from_engine_in_this_process(self):
        # Here the repository root is first on sys.path (as for every tool and test), so a stray root copy would win.
        checked, problems = install_path.check(ROOT, present_only=False)
        self.assertEqual(problems, [])
        self.assertEqual(len(checked), 20)

    def test_every_moved_module_is_imported_from_engine_in_a_fresh_interpreter(self):
        # The same check CI and the server's remote-install.sh run (-I : the script's folder is not put on the path).
        result = subprocess.run([sys.executable, "-B", "-I", "engine/install_path.py", "check"], cwd=ROOT,
                                capture_output=True, text=True, timeout=120)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), {"ok": True, "checked": 20, "problems": 0})

    def test_the_pth_line_adds_nothing_outside_a_checkout(self):
        with tempfile.TemporaryDirectory() as folder:
            result = subprocess.run([sys.executable, "-B", "-I", "-c",
                                     "import sys; print(any(p.endswith('engine') for p in sys.path))"],
                                    cwd=folder, capture_output=True, text=True, timeout=60)
        self.assertEqual(result.stdout.strip(), "False")

    def test_move_table_matches_the_files_and_the_frozen_and_protected_hashes(self):
        self.assertEqual(len(MOVES), 20)
        frozen = json.loads((ROOT / "docs/criteria/demo-final-freeze.json").read_text(encoding="utf-8"))["files"]
        protected = {}
        for name in ("tests/fixtures/c17-1-protected-files.json", "tests/fixtures/p0-2-protected-files.json"):
            protected.update(json.loads((ROOT / name).read_text(encoding="utf-8")))
        for old, entry in MOVES.items():
            with self.subTest(old=old):
                self.assertEqual(entry["path"], "engine/" + old)
                self.assertFalse((ROOT / old).exists(), "a copy is back at the old path")
                for record in (frozen, protected):
                    if old in record:
                        self.assertEqual(entry["sha256"], record[old])
                        self.assertEqual(sha256(ROOT / entry["path"]), record[old])
        self.assertEqual(sum(old in frozen for old in MOVES), 4)
        self.assertEqual(sum(old in protected for old in MOVES), 5)

    def test_install_copies_the_committed_line(self):
        line = (ROOT / "engine" / install_path.PTH).read_text(encoding="utf-8")
        self.assertEqual(line.count("\n"), 1)
        self.assertIn("os.getcwd(), 'engine'", line)
        self.assertNotIn(str(ROOT), line)  # no machine path : the server's two slots share one venv
        installed = [Path(p) / install_path.PTH for p in sys.path if (Path(p) / install_path.PTH).is_file()]
        self.assertTrue(installed, "engine/mag-engine.pth is not in this interpreter's site-packages")
        self.assertEqual(installed[0].read_text(encoding="utf-8"), line)


if __name__ == "__main__":
    unittest.main()
