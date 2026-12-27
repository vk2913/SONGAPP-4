import os
import tempfile
import unittest

from songapp4.library import LibraryManager


class TestLibrary(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.lib = LibraryManager(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_merge_m3u_preserves_and_deduplicates(self):
        folder = "Mix"
        self.lib.merge_m3u(folder, ["A.mp3", "B.mp3"])
        self.lib.merge_m3u(folder, ["B.mp3", "C.mp3"])
        m3u = os.path.join(self.tmp.name, folder, "Mix.m3u")
        with open(m3u, encoding="utf-8") as f:
            self.assertEqual(f.read().splitlines(), ["A.mp3", "B.mp3", "C.mp3"])

    def test_track_path_blocks_traversal_and_symlinks(self):
        folder = "Mix"
        os.makedirs(os.path.join(self.tmp.name, folder), exist_ok=True)
        self.lib.merge_m3u(folder, ["Song.mp3"])
        mp3 = os.path.join(self.tmp.name, folder, "Song.mp3")
        with open(mp3, "wb") as f:
            f.write(b"data")

        self.assertEqual(self.lib.track_path(folder, "Song.mp3"), os.path.realpath(mp3))
        self.assertIsNone(self.lib.track_path("../Mix", "Song.mp3"))
        self.assertIsNone(self.lib.track_path(folder, "../../etc/passwd.mp3"))

        outside = os.path.join(self.tmp.name, "outside.mp3")
        with open(outside, "wb") as f:
            f.write(b"secret")
        escape_link = os.path.join(self.tmp.name, folder, "escape.mp3")
        os.symlink(outside, escape_link)
        self.assertIsNone(self.lib.track_path(folder, "escape.mp3"))

    def test_cache_invalidates_on_delete(self):
        folder = "Mix"
        os.makedirs(os.path.join(self.tmp.name, folder), exist_ok=True)
        mp3 = os.path.join(self.tmp.name, folder, "Song.mp3")
        with open(mp3, "wb") as f:
            f.write(b"data")
        self.lib.merge_m3u(folder, ["Song.mp3"])
        self.assertEqual(len(self.lib.list_folders()[0]["files"]), 1)
        self.assertTrue(self.lib.delete_track(folder, "Song.mp3"))
        self.assertEqual(len(self.lib.list_folders()[0]["files"]), 0)


if __name__ == "__main__":
    unittest.main()
