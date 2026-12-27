"""Mac-wide duplicate detection backed by SQLite, ~/Music scan, and Spotlight."""
import os
import re
import sqlite3
import subprocess
import sys
import threading

from .config import DB_PATH, ROOT, SPOTIFY_RE, YOUTUBE_ID_RE

_NOISE_PARENS_RE = re.compile(
    r"[\(\[]\s*(?:official\s*(?:music\s*)?(?:video|audio|lyric(?:s)?\s*video|visualizer)|"
    r"lyric(?:s)?|audio|hd|hq|4k|320\s*kbps|explicit|clean|remastered(?:\s*\d{4})?)\s*[\)\]]",
    re.I,
)
_FEAT_RE = re.compile(r"\b(?:feat\.?|ft\.?|featuring)\b", re.I)
_NON_ALNUM_RE = re.compile(r"[^\w\s]", re.UNICODE)


def normalize_key(text: str) -> str:
    """Normalize a song title/filename into a canonical comparison key."""
    s = str(text or "").strip()
    if s.lower().endswith(".mp3"):
        s = s[:-4]
    s = _NOISE_PARENS_RE.sub(" ", s)
    s = _FEAT_RE.sub(" ", s)
    s = s.replace("&", " and ")
    s = _NON_ALNUM_RE.sub(" ", s.lower())
    s = re.sub(r"\s+", " ", s).strip()
    return s


def extract_youtube_id(text: str) -> str | None:
    m = YOUTUBE_ID_RE.search(str(text or ""))
    return m.group(1) if m else None


def extract_spotify_id(text: str) -> str | None:
    m = SPOTIFY_RE.search(str(text or ""))
    if m and m.group(1).lower() == "track":
        return m.group(2)
    return None


def _spotlight_find_mp3(norm_target: str, timeout: float = 2.0) -> str | None:
    """Search for matching .mp3 files anywhere on macOS via Spotlight (mdfind)."""
    if sys.platform != "darwin" or not norm_target:
        return None
    words = [w for w in norm_target.split() if len(w) >= 3]
    if not words:
        return None
    anchor = max(words, key=len)
    if not anchor.isalnum():
        return None
    query = f'kMDItemFSName == "*.mp3"c && kMDItemFSName == "*{anchor}*"c'
    try:
        r = subprocess.run(
            ["mdfind", query],
            capture_output=True,
            text=True,
            timeout=timeout,
        )
        if r.returncode != 0:
            return None
        for line in r.stdout.splitlines():
            p = line.strip()
            if not p or not p.lower().endswith(".mp3"):
                continue
            if "/.Trash/" in p or not os.path.isfile(p):
                continue
            stem = os.path.splitext(os.path.basename(p))[0]
            if normalize_key(stem) == norm_target:
                return p
    except Exception:
        return None
    return None


class DedupIndex:
    """Thread-safe SQLite + filesystem index preventing duplicate downloads across the Mac."""

    def __init__(self, db_path: str = DB_PATH, root_dir: str = ROOT, enable_spotlight: bool = True):
        self.db_path = db_path
        self.root_dir = os.path.abspath(os.path.expanduser(root_dir))
        self.enable_spotlight = enable_spotlight
        self._lock = threading.RLock()
        os.makedirs(os.path.dirname(self.db_path), exist_ok=True)
        self._conn = sqlite3.connect(self.db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_db()

    def _init_db(self) -> None:
        with self._lock:
            self._conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS tracks (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    path TEXT UNIQUE NOT NULL,
                    norm_key TEXT NOT NULL,
                    video_id TEXT,
                    spotify_id TEXT,
                    source_url TEXT,
                    size INTEGER DEFAULT 0,
                    mtime INTEGER DEFAULT 0
                );
                CREATE INDEX IF NOT EXISTS idx_tracks_norm ON tracks(norm_key);
                CREATE INDEX IF NOT EXISTS idx_tracks_vid ON tracks(video_id);
                CREATE INDEX IF NOT EXISTS idx_tracks_spot ON tracks(spotify_id);
                CREATE INDEX IF NOT EXISTS idx_tracks_url ON tracks(source_url);
                """
            )
            self._conn.commit()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def _prune_if_missing(self, path: str) -> bool:
        if os.path.isfile(path):
            return True
        with self._lock:
            self._conn.execute("DELETE FROM tracks WHERE path = ?", (path,))
            self._conn.commit()
        return False

    def sync_root(self) -> int:
        found_paths: dict[str, tuple[str, int, int]] = {}
        if os.path.isdir(self.root_dir):
            for dirpath, dirnames, filenames in os.walk(self.root_dir):
                dirnames[:] = [d for d in dirnames if not d.startswith(".tmp_")]
                for fn in filenames:
                    if not fn.lower().endswith(".mp3"):
                        continue
                    full = os.path.realpath(os.path.join(dirpath, fn))
                    try:
                        st = os.stat(full)
                    except OSError:
                        continue
                    nk = normalize_key(os.path.splitext(fn)[0])
                    if nk:
                        found_paths[full] = (nk, st.st_size, int(st.st_mtime))

        with self._lock:
            existing_rows = self._conn.execute(
                "SELECT path FROM tracks WHERE path LIKE ?",
                (os.path.realpath(self.root_dir) + os.sep + "%",),
            ).fetchall()
            for row in existing_rows:
                if row["path"] not in found_paths and not os.path.isfile(row["path"]):
                    self._conn.execute("DELETE FROM tracks WHERE path = ?", (row["path"],))

            for full, (nk, sz, mt) in found_paths.items():
                self._conn.execute(
                    """
                    INSERT INTO tracks (path, norm_key, size, mtime)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT(path) DO UPDATE SET
                        norm_key = excluded.norm_key,
                        size = excluded.size,
                        mtime = excluded.mtime
                    """,
                    (full, nk, sz, mt),
                )
            self._conn.commit()
        return len(found_paths)

    def record_track(
        self,
        path: str,
        title: str = "",
        video_id: str | None = None,
        spotify_id: str | None = None,
        source_url: str | None = None,
    ) -> None:
        real_path = os.path.realpath(path)
        stem = title or os.path.splitext(os.path.basename(real_path))[0]
        nk = normalize_key(stem)
        if not nk:
            return
        try:
            st = os.stat(real_path)
            sz, mt = st.st_size, int(st.st_mtime)
        except OSError:
            sz, mt = 0, 0
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO tracks (path, norm_key, video_id, spotify_id, source_url, size, mtime)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(path) DO UPDATE SET
                    norm_key = excluded.norm_key,
                    video_id = COALESCE(excluded.video_id, tracks.video_id),
                    spotify_id = COALESCE(excluded.spotify_id, tracks.spotify_id),
                    source_url = COALESCE(excluded.source_url, tracks.source_url),
                    size = excluded.size,
                    mtime = excluded.mtime
                """,
                (real_path, nk, video_id, spotify_id, source_url, sz, mt),
            )
            self._conn.commit()

    def remove_path(self, path: str) -> None:
        real_path = os.path.realpath(path)
        with self._lock:
            self._conn.execute("DELETE FROM tracks WHERE path = ?", (real_path,))
            self._conn.commit()

    def remove_folder(self, folder_path: str) -> None:
        prefix = os.path.realpath(folder_path) + os.sep
        with self._lock:
            self._conn.execute("DELETE FROM tracks WHERE path LIKE ?", (prefix + "%",))
            self._conn.commit()

    def find_existing(
        self,
        query: str = "",
        video_id: str | None = None,
        spotify_id: str | None = None,
        source_url: str | None = None,
    ) -> str | None:
        checks: list[tuple[str, str]] = []
        if video_id:
            checks.append(("SELECT path FROM tracks WHERE video_id = ?", video_id))
        if spotify_id:
            checks.append(("SELECT path FROM tracks WHERE spotify_id = ?", spotify_id))
        if source_url:
            checks.append(("SELECT path FROM tracks WHERE source_url = ?", source_url))
        nk = normalize_key(query)
        if nk:
            checks.append(("SELECT path FROM tracks WHERE norm_key = ?", nk))

        with self._lock:
            for sql, val in checks:
                rows = self._conn.execute(sql, (val,)).fetchall()
                for row in rows:
                    if self._prune_if_missing(row["path"]):
                        return row["path"]

        if self.enable_spotlight and nk:
            sp_path = _spotlight_find_mp3(nk)
            if sp_path:
                self.record_track(sp_path, video_id=video_id, spotify_id=spotify_id, source_url=source_url)
                return sp_path
        return None
