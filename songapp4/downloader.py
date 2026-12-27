"""Universal concurrent 320kbps MP3 downloader for YouTube, Spotify, Instagram, Apple Music, SoundCloud & 1,000+ sites."""
from concurrent.futures import ThreadPoolExecutor
import html as html_lib
import ipaddress
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import tempfile
import threading
import time
from urllib.parse import parse_qs, urlparse
import urllib.request

from .config import (
    ANSI_RE,
    BAD_TITLE_RE,
    COOKIES,
    INSTAGRAM_RE,
    JSARGS,
    MAX_ITEMS,
    PCT_RE,
    ROOT,
    SHORT_LINK_HOSTS,
    SP_KEYS,
    SPOTDL,
    SPOTIFY_RE,
    STREAMING_META_HOSTS,
    TRANSIENT_RE,
    WORKERS,
    YTDLP,
    sanitize_filename,
)
from .dedup import DedupIndex, extract_spotify_id, extract_youtube_id, normalize_key
from .library import LibraryManager

UA = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"}
BUSY_STATUSES = ("waiting", "searching", "downloading", "converting")


def _clean_meta_title(raw: str) -> str:
    s = html_lib.unescape(str(raw or "")).strip()
    s = re.sub(r"\s*[\|\-–—]\s*(Apple Music|Tidal|Deezer|Amazon Music|JioSaavn|Gaana|Shazam).*$", "", s, flags=re.I)
    s = re.sub(r"\s*(?:\((?:Single|EP)\)|[\-–—]\s*(?:Single|EP))\s*$", "", s, flags=re.I)
    s = re.sub(r"\s+on\s+(Apple Music|Spotify|Tidal|Deezer)$", "", s, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip()
    return s


class DownloadManager:
    """Manages queue state, universal link expansion, concurrent 320kbps downloads, and Mac-wide dedup."""

    def __init__(self, dedup: DedupIndex, library: LibraryManager, root_dir: str = ROOT, workers: int = WORKERS):
        self.dedup = dedup
        self.library = library
        self.root_dir = os.path.abspath(os.path.expanduser(root_dir))
        self.workers = max(1, workers)
        self.lock = threading.RLock()
        self.state = {"items": [], "running": False, "folder": ""}
        self._yt = None

    @property
    def yt(self):
        with self.lock:
            if self._yt is None:
                from ytmusicapi import YTMusic
                self._yt = YTMusic()
            return self._yt

    def snapshot(self) -> dict:
        with self.lock:
            return {
                "items": [{k: v for k, v in i.items() if not k.startswith("_")} for i in self.state["items"]],
                "running": self.state["running"],
                "folder": self.state["folder"],
            }

    def is_active(self) -> bool:
        with self.lock:
            return self.state["running"] or any(i["status"] in BUSY_STATUSES for i in self.state["items"])

    def cands(self, q: str) -> list[dict]:
        out = []
        for r in self.yt.search(q, filter="songs", limit=8):
            if not r.get("videoId") or (r.get("duration_seconds") or 0) > 600:
                continue
            if BAD_TITLE_RE.search(r["title"]) and not BAD_TITLE_RE.search(q):
                continue
            a = ", ".join(x["name"] for x in r.get("artists", []))
            out.append({"vid": r["videoId"], "label": f'{a} - {r["title"]}', "dur": r.get("duration") or "", "kind": "audio"})
        return out

    def cands_video(self, q: str) -> list[dict]:
        out = []
        try:
            for r in self.yt.search(q, filter="videos", limit=8):
                if not r.get("videoId") or (r.get("duration_seconds") or 0) > 900:
                    continue
                a = ", ".join(x["name"] for x in (r.get("artists") or []))
                t = r["title"]
                out.append(
                    {
                        "vid": r["videoId"],
                        "label": t if (not a or a.lower() in t.lower()) else f"{a} - {t}",
                        "dur": r.get("duration") or "",
                        "kind": "video",
                    }
                )
        except Exception:
            pass
        return out

    @staticmethod
    def _is_public_url(url: str) -> bool:
        """Block non-HTTP(S) schemes and private/loopback/link-local IPs (SSRF protection)."""
        try:
            u = urlparse(url)
            if u.scheme.lower() not in ("http", "https") or not u.hostname:
                return False
            host = u.hostname.lower()
            if host in ("localhost", "ip6-localhost"):
                return False
            infos = socket.getaddrinfo(host, None)
            for info in infos:
                ip = ipaddress.ip_address(info[4][0].split("%")[0])
                if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
                    return False
            return True
        except Exception:
            return False

    @classmethod
    def _http_get(cls, url: str, timeout: int = 12) -> str:
        if not cls._is_public_url(url):
            raise ValueError("Blocked non-public URL")
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
            final_url = r.geturl()
            if final_url and final_url != url and not cls._is_public_url(final_url):
                raise ValueError("Blocked redirect to non-public URL")
            return r.read(1024 * 1024).decode("utf-8", "replace")

    @classmethod
    def _resolve_redirect(cls, url: str, timeout: int = 8) -> tuple[str, str]:
        """Follow redirects for short/share links, returning (final_url, html_snippet)."""
        if not cls._is_public_url(url):
            return url, ""
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                final_url = r.geturl() or url
                if not cls._is_public_url(final_url):
                    return url, ""
                body = r.read(256 * 1024).decode("utf-8", "replace")
                return final_url, body
        except Exception:
            return url, ""

    @staticmethod
    def _extract_google_song_query(url: str, page_html: str = "") -> str | None:
        """Extract song query from Google Search / Share URLs (e.g. share.google -> google.com/search?q=...)."""
        u = urlparse(url)
        host = (u.hostname or "").lower()
        if "google." not in host or not u.path.startswith("/search"):
            return None
        q = (parse_qs(u.query).get("q") or [""])[0].strip()
        if q:
            q = re.sub(r"\b(lyrics|song|mp3|download|full\s*song|official\s*(?:audio|video))\b", "", q, flags=re.I)
            q = re.sub(r"\s+", " ", q).strip()
        if page_html:
            tt = re.search(r"<title[^>]*>(.*?)</title>", page_html, re.S | re.I)
            if tt:
                t_clean = _clean_meta_title(tt.group(1))
                if t_clean and "google search" not in t_clean.lower():
                    # If title has extra mix info not in q (e.g., q="Elderbrook Cola", title="Cola (Club Mix)")
                    if q and q.lower() not in t_clean.lower() and t_clean.lower() not in q.lower():
                        # Combine artist token from q if title lacks it
                        return q
                    return t_clean if len(t_clean) > len(q) else (q or t_clean)
        return q or None

    def spotify_tracks(self, url: str) -> list[tuple[str, str | None]]:
        """Extract track names fast via Spotify's embed endpoint (~0.3s), falling back to spotdl save (30s cap)."""
        m = SPOTIFY_RE.search(url)
        if not m:
            return []
        kind, sid = m.group(1).lower(), m.group(2)

        names = []
        not_found = False
        try:
            page = self._http_get(f"https://open.spotify.com/embed/{kind}/{sid}", timeout=12)
            nd = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', page, re.S)
            if nd:
                page_props = json.loads(nd.group(1)).get("props", {}).get("pageProps", {})
                if page_props.get("status") == 404:
                    not_found = True
                else:
                    ent = page_props.get("state", {}).get("data", {}).get("entity", {})
                    for t in ent.get("trackList") or []:
                        title, art = (t.get("title") or "").strip(), (t.get("subtitle") or "").strip()
                        if title:
                            names.append((f"{art} - {title}" if art else title))
                    if not names and ent.get("name"):
                        art = ", ".join(a.get("name", "") for a in (ent.get("artists") or []) if a.get("name"))
                        names.append((f"{art} - {ent['name']}" if art else ent["name"]))
        except Exception:
            pass
        if names:
            return [(re.sub(r"\s+", " ", n.replace("\xa0", " ")).strip(), None) for n in names]
        if not_found:
            return []

        tmp = os.path.join(tempfile.gettempdir(), f"songapp4_{secrets.token_hex(4)}.spotdl")
        try:
            subprocess.run(
                SPOTDL + ["save", f"https://open.spotify.com/{kind}/{sid}", "--save-file", tmp] + SP_KEYS,
                capture_output=True,
                text=True,
                errors="replace",
                timeout=30,
            )
            with open(tmp, encoding="utf-8") as f:
                res = []
                for t in json.load(f):
                    nm = (t.get("name") or "").strip()
                    art = ", ".join(t.get("artists") or []) or (t.get("artist") or "")
                    if nm:
                        res.append(((f"{art} - {nm}" if art else nm), None))
                if res:
                    return res
        except Exception:
            pass
        finally:
            try:
                os.remove(tmp)
            except OSError:
                pass
        return []

    def streaming_meta_tracks(self, url: str) -> list[str]:
        """Extract Artist - Title from DRM streaming platforms (Apple Music, Tidal, Deezer, JioSaavn, Shazam, etc.)."""
        try:
            page = self._http_get(url, timeout=10)
        except Exception:
            return []

        # 1. Try JSON-LD MusicRecording / MusicAlbum / MusicPlaylist
        tracks: list[str] = []
        for jm in re.finditer(r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>', page, re.S | re.I):
            try:
                data = json.loads(jm.group(1))
            except Exception:
                continue
            objs = data if isinstance(data, list) else [data]
            for obj in objs:
                if not isinstance(obj, dict):
                    continue
                if isinstance(obj.get("track"), list):
                    for tr in obj["track"]:
                        if isinstance(tr, dict) and tr.get("name"):
                            by = tr.get("byArtist", {})
                            art = by.get("name", "") if isinstance(by, dict) else ""
                            tracks.append(_clean_meta_title(f"{art} - {tr['name']}" if art else tr["name"]))
                elif obj.get("@type") in ("MusicRecording", "AudioObject") and obj.get("name"):
                    by = obj.get("byArtist", {})
                    art = by.get("name", "") if isinstance(by, dict) else ""
                    tracks.append(_clean_meta_title(f"{art} - {obj['name']}" if art else obj["name"]))
        if tracks:
            return [t for t in tracks if t]

        # 2. Fallback to OpenGraph / <title>
        og = re.search(r'<meta[^>]+property=["\']og:title["\'][^>]+content=["\']([^"\']+)["\']', page, re.I)
        if not og:
            og = re.search(r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:title["\']', page, re.I)
        if og:
            cleaned = _clean_meta_title(og.group(1))
            if cleaned:
                return [cleaned]
        tt = re.search(r"<title[^>]*>(.*?)</title>", page, re.S | re.I)
        if tt:
            cleaned = _clean_meta_title(tt.group(1))
            if cleaned:
                return [cleaned]
        return []

    @staticmethod
    def _cookie_args() -> list[str]:
        if not COOKIES:
            return []
        if os.path.isfile(COOKIES):
            return ["--cookies", COOKIES]
        if re.fullmatch(r"(chrome|safari|firefox|edge|brave|opera|vivaldi)", COOKIES.lower()):
            return ["--cookies-from-browser", COOKIES]
        return []

    def _expand_one(self, it: dict) -> list[dict]:
        if not it.get("link"):
            return [it]
        with self.lock:
            it["status"] = "searching"
        url = it["query"]

        if not re.match(r"^https?://", url, re.I):
            it["status"] = "failed"
            it["hint"] = "Invalid URL."
            return [it]

        if not self._is_public_url(url):
            it["status"] = "failed"
            it["hint"] = "Blocked private or invalid URL."
            return [it]

        host = (urlparse(url).hostname or "").lower()
        prefetched_html = ""
        if any(host == h or host.endswith("." + h) for h in SHORT_LINK_HOSTS):
            url, prefetched_html = self._resolve_redirect(url)
            host = (urlparse(url).hostname or "").lower()

        # Google Search / Share links (e.g. share.google/... -> google.com/search?q=...)
        google_q = self._extract_google_song_query(url, prefetched_html)
        if google_q:
            return [{"query": google_q, "found": google_q, "status": "waiting", "pct": 0}]

        if SPOTIFY_RE.search(url):
            names = self.spotify_tracks(url)
            if names:
                return [{"query": n, "found": n, "status": "waiting", "pct": 0} for n, _ in names]
            it["status"] = "failed"
            it["hint"] = "Could not read this Spotify link. Make sure it is a public track, album or playlist link."
            return [it]

        if any(h in host for h in STREAMING_META_HOSTS):
            names = self.streaming_meta_tracks(url)
            if names:
                return [{"query": n, "found": n, "status": "waiting", "pct": 0} for n in names]
            it["status"] = "failed"
            it["hint"] = "Could not read song details from this link. Paste 'Artist - Song' directly instead."
            return [it]

        # Fast path: single YouTube / YT Music track without playlist param (~0.2s via YTMusic)
        single_vid = extract_youtube_id(url)
        if single_vid and "list=" not in url.lower():
            try:
                info = self.yt.get_song(single_vid).get("videoDetails", {})
                title = (info.get("title") or "").strip()
                author = re.sub(r"\s*-\s*Topic$", "", (info.get("author") or "").strip())
                if title:
                    nm = title if (not author or author.lower() in title.lower()) else f"{author} - {title}"
                    return [{"query": nm, "found": nm, "status": "waiting", "pct": 0, "vid": single_vid}]
            except Exception:
                pass

        # Universal yt-dlp expansion: YouTube playlists, Instagram Reels/Posts/Audio, SoundCloud, Bandcamp, TikTok, etc.
        try:
            cmd = YTDLP + JSARGS + self._cookie_args() + ["--flat-playlist", "-J", "--", url]
            r = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
            d = json.loads(r.stdout)
            out = []
            for e in d.get("entries") or [d]:
                if not e or not e.get("id"):
                    continue
                a = re.sub(
                    r"\s*-\s*Topic$",
                    "",
                    e.get("artist") or e.get("uploader") or e.get("channel") or e.get("creator") or "",
                )
                t = e.get("title") or e["id"]
                nm = t if (not a or a.lower() in t.lower()) else f"{a} - {t}"
                ext_key = (e.get("extractor_key") or d.get("extractor_key") or "").lower()
                item = {"query": nm, "found": nm, "status": "waiting", "pct": 0}
                if "youtube" in ext_key or (not ext_key and re.fullmatch(r"[\w-]{11}", str(e["id"]))):
                    item["vid"] = str(e["id"])
                else:
                    wurl = str(e.get("webpage_url") or e.get("url") or url)
                    if re.match(r"^https?://", wurl, re.I):
                        item["direct_url"] = wurl
                    else:
                        continue
                out.append(item)
            if out:
                return out
        except Exception:
            pass

        # Last-resort fallback for Instagram or generic webpages:
        if INSTAGRAM_RE.search(url):
            return [{"query": url, "found": "Instagram Audio", "status": "waiting", "pct": 0, "direct_url": url}]

        # Generic webpage fallback: extract embedded YouTube/Spotify link or page title to search on YT Music
        if not prefetched_html:
            try:
                prefetched_html = self._http_get(url, timeout=8)
            except Exception:
                prefetched_html = ""
        if prefetched_html:
            yt_m = extract_youtube_id(prefetched_html)
            if yt_m:
                return self._expand_one({"query": f"https://music.youtube.com/watch?v={yt_m}", "link": True, "status": "waiting"})
            sp_m = SPOTIFY_RE.search(prefetched_html)
            if sp_m:
                return self._expand_one({"query": f"https://{sp_m.group(0)}", "link": True, "status": "waiting"})
            tt = re.search(r"<title[^>]*>(.*?)</title>", prefetched_html, re.S | re.I)
            if tt:
                t_clean = _clean_meta_title(tt.group(1))
                if t_clean and len(t_clean) >= 3:
                    return [{"query": t_clean, "found": t_clean, "status": "waiting", "pct": 0}]

        it["status"] = "failed"
        it["hint"] = "Could not read this link. Check it is public (or set SONGAPP_COOKIES=chrome for Instagram/login links)."
        return [it]

    def expand(self) -> None:
        with self.lock:
            items = list(self.state["items"])
        if any(it.get("link") for it in items):
            with ThreadPoolExecutor(max_workers=min(5, max(1, len(items)))) as pool:
                chunks = list(pool.map(self._expand_one, items))
            new = [entry for chunk in chunks for entry in chunk]
        else:
            new = items
        with self.lock:
            self.state["items"] = new[:MAX_ITEMS]

    @staticmethod
    def hint_for(err: str) -> str:
        e = (err or "").lower()
        if not e:
            return "Unknown error. Press Retry, or open Check setup."
        if "instagram" in e and any(k in e for k in ("login", "cookies", "rate", "challenge", "empty")):
            return "Instagram asked for login. Start with SONGAPP_COOKIES=chrome (or safari / firefox) while logged in."
        if "no module named spotdl" in e or "not found: 'spotdl'" in e:
            return "spotdl is not installed here. Run install.command again."
        if ("client" in e and ("credential" in e or "secret" in e or "id" in e)) or (
            "rate" in e and "limit" in e and "spotify" in e
        ):
            return "Spotify is limiting the shared key. Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET."
        if "no such file" in e or "not found: 'yt-dlp'" in e:
            return "yt-dlp is not installed here. Run install.command again."
        if "ffmpeg" in e or "ffprobe" in e:
            return "ffmpeg is missing or broken. Run: brew install ffmpeg"
        if any(k in e for k in ("javascript", "js runtime", "challenge", "signature", "n function", "requested format is not available")):
            return "yt-dlp needs a JavaScript runtime. Run: brew install deno, then restart the app."
        if any(k in e for k in ("sign in", "not a bot", "cookies", "login")):
            return "Site wants a login check. Start with SONGAPP_COOKIES=chrome (or safari / firefox)."
        if "429" in e or "too many requests" in e:
            return "Site is rate-limiting you. Wait a few minutes, then Retry."
        if "403" in e:
            return "Site refused the download (403). Run update.command, then Retry."
        if any(k in e for k in ("unavailable", "not available", "private", "blocked", "copyright")):
            return "This version isn't available. Try another version from the 3-dot menu."
        if any(k in e for k in ("timed out", "connection", "network", "resolve")):
            return "Network problem. Check your internet, then Retry."
        return "Press Retry. If it keeps failing, open Check setup."

    def run_yt(self, it: dict, stage_dir: str, safe: str, thumb: bool) -> tuple[int, str]:
        direct_url = str(it.get("direct_url", ""))
        vid = str(it.get("vid", ""))
        if direct_url:
            if not re.match(r"^https?://", direct_url, re.I):
                return 1, "Invalid URL"
            target_url = direct_url
        else:
            if not re.fullmatch(r"[\w-]{6,20}", vid):
                return 1, "Invalid video ID"
            target_url = "https://music.youtube.com/watch?v=" + vid

        cmd = (
            YTDLP
            + JSARGS
            + self._cookie_args()
            + [
                "-f",
                "bestaudio/best",
                "-x",
                "--audio-format",
                "mp3",
                "--audio-quality",
                "0",
                "--postprocessor-args",
                "ffmpeg:-b:a 320k -ar 44100",
                "--concurrent-fragments",
                "4",
                "--add-metadata",
                "--no-overwrites",
                "--no-playlist",
                "--newline",
                "--retries",
                "3",
                "--socket-timeout",
                "15",
            ]
        )
        if thumb:
            cmd += ["--embed-thumbnail", "--convert-thumbnails", "jpg"]
        ffmpeg_bin = shutil.which("ffmpeg") or next(
            (p for p in ("/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg") if os.path.isfile(p)), ""
        )
        if ffmpeg_bin:
            cmd += ["--ffmpeg-location", os.path.dirname(ffmpeg_bin)]
        cmd += ["-o", os.path.join(stage_dir, safe.replace("%", "%%") + ".%(ext)s"), "--", target_url]

        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace", bufsize=1)
        err = ""
        for line in proc.stdout:
            m = PCT_RE.search(line)
            if line.startswith("[download]") and m:
                with self.lock:
                    it["pct"] = max(it["pct"], min(float(m.group(1)) * 0.9, 90))
            elif line.startswith(("[ExtractAudio]", "[Metadata]", "[EmbedThumbnail]")):
                with self.lock:
                    it["status"], it["pct"] = "converting", max(it["pct"], 95)
            elif line.startswith("ERROR"):
                err = line.strip()[:240]
        code = proc.wait()
        ok = code == 0 and os.path.isfile(os.path.join(stage_dir, safe + ".mp3"))
        return (0 if ok else (code or 1)), ("" if ok else err)

    def _claim_or_duplicate(self, it: dict, batch_seen: set[str], out_dir: str) -> str | None:
        vid = it.get("vid") or extract_youtube_id(it.get("query", ""))
        spot_id = extract_spotify_id(it.get("spot") or it.get("query") or "")
        direct_url = it.get("direct_url")
        label = it.get("found") or it.get("query") or ""
        nk = normalize_key(label)

        with self.lock:
            own_keys = it.setdefault("_claimed_keys", set())
            keys = [
                k
                for k in (
                    f"v:{vid}" if vid else "",
                    f"s:{spot_id}" if spot_id else "",
                    f"u:{direct_url}" if direct_url else "",
                    f"n:{nk}" if nk else "",
                )
                if k
            ]
            new_keys = [k for k in keys if k not in own_keys]
            if any(k in batch_seen for k in new_keys):
                return "Duplicate in this batch"

        existing = self.dedup.find_existing(query=label, video_id=vid, spotify_id=spot_id, source_url=direct_url)
        if existing:
            return f"Already on Mac: {existing}"

        safe = sanitize_filename(label)
        target = os.path.join(out_dir, safe + ".mp3")
        if os.path.isfile(target):
            self.dedup.record_track(target, title=label, video_id=vid, spotify_id=spot_id, source_url=direct_url)
            return f"Already on Mac: {target}"

        with self.lock:
            own_keys = it.setdefault("_claimed_keys", set())
            new_keys = [k for k in keys if k not in own_keys]
            if any(k in batch_seen for k in new_keys):
                return "Duplicate in this batch"
            batch_seen.update(new_keys)
            own_keys.update(new_keys)
        return None

    def _download_atomic(self, it: dict, out_dir: str, files: list[str]) -> None:
        with self.lock:
            it["status"], it["pct"], it["err"], it["hint"] = "downloading", 0, "", ""
        safe = sanitize_filename(it["found"] or it["query"])
        stage_dir = os.path.join(out_dir, f".tmp_{secrets.token_hex(4)}")
        os.makedirs(stage_dir, exist_ok=True)
        try:
            code, err = self.run_yt(it, stage_dir, safe, True)
            if code != 0 and re.search(r"thumbnail|postprocessing", err, re.I):
                code, err = self.run_yt(it, stage_dir, safe, False)
            elif code != 0 and TRANSIENT_RE.search(err):
                time.sleep(3)
                code, err = self.run_yt(it, stage_dir, safe, True)

            staged_mp3 = os.path.join(stage_dir, safe + ".mp3")
            if code == 0 and os.path.isfile(staged_mp3) and os.path.getsize(staged_mp3) > 0:
                final_mp3 = os.path.join(out_dir, safe + ".mp3")
                shutil.move(staged_mp3, final_mp3)
                spot_id = extract_spotify_id(it.get("spot") or it.get("query") or "")
                self.dedup.record_track(
                    final_mp3,
                    title=it["found"] or it["query"],
                    video_id=it.get("vid"),
                    spotify_id=spot_id,
                    source_url=it.get("direct_url"),
                )
                with self.lock:
                    it["status"], it["pct"] = "done", 100
                    files.append(safe + ".mp3")
            else:
                with self.lock:
                    it["status"], it["err"], it["hint"] = "failed", err, self.hint_for(err)
        finally:
            shutil.rmtree(stage_dir, ignore_errors=True)

    def process_item(self, it: dict, out_dir: str, files: list[str], batch_seen: set[str], skip_dedup: bool = False) -> None:
        if it["status"] == "failed" and not it.get("vid") and not it.get("direct_url"):
            return

        if not skip_dedup:
            dup_reason = self._claim_or_duplicate(it, batch_seen, out_dir)
            if dup_reason:
                with self.lock:
                    it["status"], it["pct"], it["hint"] = "duplicate", 100, dup_reason
                return

        if not it.get("vid") and not it.get("spot") and not it.get("direct_url"):
            with self.lock:
                it["status"] = "searching"
            try:
                cs = self.cands(it["query"])
            except Exception:
                cs = []
            if not cs:
                with self.lock:
                    it["status"], it["hint"] = "not found", "Could not find this song. Add the artist name, or paste a link."
                return
            it["vid"], it["found"] = cs[0]["vid"], cs[0]["label"]

            if not skip_dedup:
                dup_reason = self._claim_or_duplicate(it, batch_seen, out_dir)
                if dup_reason:
                    with self.lock:
                        it["status"], it["pct"], it["hint"] = "duplicate", 100, dup_reason
                    return

        try:
            self._download_atomic(it, out_dir, files)
        except Exception as e:
            with self.lock:
                it["status"], it["err"] = "failed", str(e)[:200]
                it["hint"] = self.hint_for(it["err"])

    def start_batch(self, songs: list[str], folder: str) -> None:
        items = [
            {"query": s, "found": "", "status": "waiting", "pct": 0, "link": s.lower().startswith("http")}
            for s in songs[:MAX_ITEMS]
        ]
        with self.lock:
            self.state.update(items=items, running=True, folder=folder)
        threading.Thread(target=self._run_worker, args=(folder,), daemon=True).start()

    def _run_worker(self, folder: str) -> None:
        out_dir = os.path.join(self.root_dir, folder)
        os.makedirs(out_dir, exist_ok=True)
        self.dedup.sync_root()
        self.expand()
        files: list[str] = []
        batch_seen: set[str] = set()
        with self.lock:
            items = list(self.state["items"])
        with ThreadPoolExecutor(max_workers=self.workers) as pool:
            futures = [pool.submit(self.process_item, it, out_dir, files, batch_seen, False) for it in items]
            for fut in futures:
                fut.result()
        if files:
            self.library.merge_m3u(folder, files)
        with self.lock:
            self.state["running"] = False

    def retry_items(self, indices: list[int]) -> bool:
        with self.lock:
            if self.is_active() or not self.state["folder"]:
                return False
            folder = self.state["folder"]
            pick = []
            for idx in indices:
                if 0 <= idx < len(self.state["items"]):
                    it = self.state["items"][idx]
                    if it["status"] in ("failed", "not found"):
                        it.update(status="waiting", pct=0, err="", hint="")
                        pick.append(it)
            if not pick:
                return False
        threading.Thread(target=self._run_retry, args=(folder, pick), daemon=True).start()
        return True

    def _run_retry(self, folder: str, pick: list[dict]) -> None:
        out_dir = os.path.join(self.root_dir, folder)
        os.makedirs(out_dir, exist_ok=True)
        files: list[str] = []
        batch_seen: set[str] = set()
        with ThreadPoolExecutor(max_workers=self.workers) as pool:
            futures = []
            for it in pick:
                if it.get("link") and not it.get("vid") and not it.get("direct_url"):
                    with self.lock:
                        it["status"], it["hint"] = "failed", "Could not read this link. Paste it again as a new batch."
                    continue
                futures.append(pool.submit(self.process_item, it, out_dir, files, batch_seen, False))
            for fut in futures:
                fut.result()
        if files:
            self.library.merge_m3u(folder, files)

    def download_alt(self, vid: str, label: str) -> None:
        with self.lock:
            folder = self.state["folder"]
            if not folder:
                return
            out_dir = os.path.join(self.root_dir, folder)
            os.makedirs(out_dir, exist_ok=True)
            base_label = sanitize_filename(label, 120) or vid
            found = base_label
            n = 2
            while os.path.exists(os.path.join(out_dir, sanitize_filename(found) + ".mp3")):
                found = f"{base_label} (v{n})"
                n += 1
            it = {"query": base_label, "found": found, "status": "waiting", "pct": 0, "vid": vid, "alt": True}
            self.state["items"].append(it)
        threading.Thread(target=self._run_alt, args=(folder, out_dir, it), daemon=True).start()

    def _run_alt(self, folder: str, out_dir: str, it: dict) -> None:
        files: list[str] = []
        self.process_item(it, out_dir, files, set(), skip_dedup=True)
        if files:
            self.library.merge_m3u(folder, files)


def _sh(cmd: list[str], timeout: int = 20) -> tuple[int, str]:
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return r.returncode, (r.stdout + r.stderr).strip()
    except Exception as e:
        return -1, str(e)


def diagnose() -> list[dict]:
    res = []
    c, o = _sh(YTDLP + ["--version"])
    res.append({"name": "yt-dlp", "ok": c == 0, "detail": o.splitlines()[0] if c == 0 and o else "not found",
                "fix": "" if c == 0 else "Run install.command again."})
    c, o = _sh(SPOTDL + ["--version"])
    res.append({"name": "spotdl (Spotify fallback)", "ok": c == 0, "detail": o.splitlines()[-1][:60] if c == 0 and o else "not found",
                "fix": "" if c == 0 else "Run install.command again."})
    c, o = _sh(["ffmpeg", "-version"])
    res.append({"name": "ffmpeg", "ok": c == 0, "detail": o.splitlines()[0][:60] if c == 0 and o else "not found",
                "fix": "" if c == 0 else "Run: brew install ffmpeg"})
    js = shutil.which("deno") or shutil.which("node")
    res.append({"name": "JavaScript runtime", "ok": bool(js), "detail": js or "none found",
                "fix": "" if js else "Run: brew install deno, then restart the app."})
    c, o = _sh(YTDLP + JSARGS + ["--simulate", "-f", "bestaudio/best", "--no-playlist",
                                 "https://www.youtube.com/watch?v=jNQXAC9IVRw"], 90)
    err = next((l for l in o.splitlines() if l.startswith("ERROR")), o[-200:])
    res.append({"name": "YouTube test", "ok": c == 0, "detail": "can read a test video" if c == 0 else err[:200],
                "fix": "" if c == 0 else DownloadManager.hint_for(err)})
    return res
