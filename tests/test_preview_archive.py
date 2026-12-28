import tempfile
import unittest
from unittest.mock import patch
import zlib
from pathlib import Path

from scripts.build_preview import build


class ArchiveTest(unittest.TestCase):
    def test_rebuild_preserves_first_archive_and_warns(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "sample.html"
            output = Path(tmp) / "out"
            snapshot = dict(schema=1, assets={})
            source.write_text("first")
            assets = source.with_name("sample_files")
            assets.mkdir()
            image = assets / "sample.txt"
            image.write_text("one")
            build(snapshot, output, source)
            archive = output / "原始网页存档.zip"
            before = archive.read_bytes()
            self.assertNotIn("archive_warning", build(snapshot, output, source))
            with patch('zipfile.ZipFile.read', side_effect=zlib.error("damaged")):
                self.assertIn("无法核实", build(snapshot, output, source)["archive_warning"])
            image.write_text("two")
            self.assertIn("archive_warning", build(snapshot, output, source))
            image.write_text("one")
            source.write_text("second")
            result = build(snapshot, output, source)
            self.assertIn(result["archive_warning"], (output / "使用说明.txt").read_text("utf-8-sig"))
            self.assertEqual(before, archive.read_bytes())
            self.assertIn("archive_warning", build(snapshot, output))
