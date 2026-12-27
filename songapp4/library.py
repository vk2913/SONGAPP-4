"""Cached library scanner, non-destructive .m3u playlist manager, and safe file operations."""
import os
import threading

from .config import ROOT


class LibraryManager:
    """Thread-safe, cached view of downloaded folders and .m3u playlists under root_dir."""

    def __init__(self, root_dir: str = ROOT):
        self.root_dir = os.path.abspath(os.path.expanduser(root_dir))
        self._lock = threading.RLock()
        self._cache: list[dict] | None = None

    def invalidate(self) -> None:
        with self._lock:
            self._cache = None

    def list_folders(self, force: bool = False) -> list[dict]:
        with self._lock:
            if self._cache is not None and not force:
                return self._cache
            res = []
            if os.path.isdir(self.root_dir):
                for d in sorted(os.listdir(self.root_dir)):
                    if not d or d.startswith("."):
                        continue
                    p = os.path.join(self.root_dir, d)
                    if not os.path.isdir(p) or os.path.islink(p):
                        continue
                    m3u = os.path.join(p, d + ".m3u")
                    if os.path.isfile(m3u):
                        fs = sorted(f for f in os.listdir(p) if f.lower().endswith(".mp3"))
                        meta = {}
                        for f in fs:
                            fp = os.path.join(p, f)
                            try:
                                st = os.stat(fp)
                                meta[f] = [int(st.st_mtime), st.st_size]
                            except OSError:
                                pass
                        valid_fs = [f for f in fs if f in meta]
                        res.append(
                            {
                                "folder": d,
                                "files": valid_fs,
                                "meta": meta,
                                "mtime": max((v[0] for v in meta.values()), default=0),
                            }
                        )
            self._cache = res
            return res

    def folder_exists(self, folder: str) -> bool:
        return any(g["folder"] == folder for g in self.list_folders())

    def folder_files(self, folder: str) -> list[str] | None:
        for g in self.list_folders():
            if g["folder"] == folder:
                return g["files"]
        return None

    def track_path(self, folder: str, fn: str) -> str | None:
        """Resolve a track path safely, blocking path traversal and escaping symlinks."""
        if not folder or not fn or os.sep in folder or "/" in folder or "\\" in folder or folder.startswith("."):
            return None
        if os.sep in fn or "/" in fn or "\\" in fn or fn.startswith("."):
            return None
        real_root = os.path.realpath(self.root_dir)
        base = os.path.realpath(os.path.join(real_root, folder))
        if not base.startswith(real_root + os.sep):
            return None
        if not os.path.isfile(os.path.join(base, folder + ".m3u")):
            return None
        p = os.path.realpath(os.path.join(base, fn))
        if not p.startswith(base + os.sep) or not p.lower().endswith(".mp3"):
            return None
        return p if os.path.isfile(p) else None

    def merge_m3u(self, folder: str, new_files: list[str]) -> None:
        """Append new_files to <folder>.m3u without duplicating or wiping existing entries."""
        if not new_files:
            return
        base = os.path.join(self.root_dir, folder)
        os.makedirs(base, exist_ok=True)
        m3u = os.path.join(base, folder + ".m3u")
        existing: list[str] = []
        seen: set[str] = set()
        if os.path.isfile(m3u):
            try:
                with open(m3u, encoding="utf-8") as f:
                    for line in f.read().splitlines():
                        s = line.strip()
                        if s and s not in seen:
                            existing.append(s)
                            seen.add(s)
            except OSError:
                pass
        for fn in new_files:
            s = fn.strip()
            if s and s not in seen:
                existing.append(s)
                seen.add(s)
        with open(m3u, "w", encoding="utf-8") as f:
            f.write("\n".join(existing))
        self.invalidate()

    def drop_from_m3u(self, folder: str, fn: str) -> None:
        m3u = os.path.join(self.root_dir, folder, folder + ".m3u")
        try:
            with open(m3u, encoding="utf-8") as f:
                lines = [x for x in f.read().splitlines() if x and x != fn]
            with open(m3u, "w", encoding="utf-8") as f:
                f.write("\n".join(lines))
        except OSError:
            pass
        self.invalidate()

    def delete_track(self, folder: str, fn: str, dedup=None) -> bool:
        p = self.track_path(folder, fn)
        if not p:
            return False
        try:
            os.remove(p)
        except OSError:
            return False
        self.drop_from_m3u(folder, fn)
        if dedup is not None:
            dedup.remove_path(p)
        self.invalidate()
        return True

    def delete_folder(self, folder: str, dedup=None) -> bool:
        if not self.folder_exists(folder):
            return False
        base = os.path.realpath(os.path.join(self.root_dir, folder))
        real_root = os.path.realpath(self.root_dir)
        if not base.startswith(real_root + os.sep):
            return False
        files = self.folder_files(folder) or []
        for fn in files:
            try:
                os.remove(os.path.join(base, fn))
            except OSError:
                pass
        try:
            m3u = os.path.join(base, folder + ".m3u")
            if os.path.isfile(m3u):
                os.remove(m3u)
            os.rmdir(base)
        except OSError:
            pass
        if dedup is not None:
            dedup.remove_folder(base)
        self.invalidate()
        return True
