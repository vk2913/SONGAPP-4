import os
import tempfile
import unittest

from songapp4.dedup import DedupIndex, extract_spotify_id, extract_youtube_id, normalize_key


class TestDedup(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.music_dir = os.path.join(self.tmp.name, "Music")
        os.makedirs(self.music_dir, exist_ok=True)
        self.db_path = os.path.join(self.tmp.name, "index.db")
        self.idx = DedupIndex(db_path=self.db_path, root_dir=self.music_dir, enable_spotlight=False)

    def tearDown(self):
        self.idx.close()
        self.tmp.cleanup()

    def test_normalize_strips_noise_and_punctuation(self):
        self.assertEqual(
            normalize_key("Anyma - Pictures Of You (Official Audio) [320kbps]"),
            "anyma pictures of you",
        )
        self.assertEqual(
            normalize_key("Artist feat. Guest - Song Title (Lyrics).mp3"),
            "artist guest song title",
        )

    def test_extract_ids(self):
        self.assertEqual(
            extract_youtube_id("https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RD"),
            "dQw4w9WgXcQ",
        )
        self.assertEqual(
            extract_youtube_id("https://youtu.be/dQw4w9WgXcQ"),
            "dQw4w9WgXcQ",
        )
        self.assertEqual(
            extract_spotify_id("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=123"),
            "4uLU6hMCjMI75M1A2tKUQC",
        )
        self.assertIsNone(extract_spotify_id("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"))

    def test_sync_and_self_healing_when_deleted(self):
        folder = os.path.join(self.music_dir, "House")
        os.makedirs(folder, exist_ok=True)
        mp3 = os.path.join(folder, "Adam Beyer - Your Mind.mp3")
        with open(mp3, "wb") as f:
            f.write(b"ID3test")

        count = self.idx.sync_root()
        self.assertEqual(count, 1)
        self.assertEqual(self.idx.find_existing("Adam Beyer - Your Mind (Official Audio)"), os.path.realpath(mp3))

        os.remove(mp3)
        self.assertIsNone(self.idx.find_existing("Adam Beyer - Your Mind"))

    def test_record_and_match_by_ids_and_source_url(self):
        mp3 = os.path.join(self.music_dir, "Track.mp3")
        with open(mp3, "wb") as f:
            f.write(b"ID3test")
        self.idx.record_track(
            mp3,
            title="Different File Name",
            video_id="abc12345678",
            spotify_id="sp999",
            source_url="https://www.instagram.com/reel/XYZ123/",
        )
        self.assertEqual(self.idx.find_existing("unrelated", video_id="abc12345678"), os.path.realpath(mp3))
        self.assertEqual(self.idx.find_existing("unrelated", spotify_id="sp999"), os.path.realpath(mp3))
        self.assertEqual(
            self.idx.find_existing("unrelated", source_url="https://www.instagram.com/reel/XYZ123/"),
            os.path.realpath(mp3),
        )


if __name__ == "__main__":
    unittest.main()
