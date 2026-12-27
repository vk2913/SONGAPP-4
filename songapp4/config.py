"""Configuration, environment settings, and filename/tool helpers for SONGAPP 4."""
import importlib.util
import os
import re
import secrets
import shutil
import sys

APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC_DIR = os.path.join(APP_DIR, "static")

PORT = int(os.environ.get("SONGAPP_PORT", "8765"))
LAN = os.environ.get("SONGAPP_LAN") == "1"
KEY = os.environ.get("SONGAPP_KEY") or secrets.token_urlsafe(16)
CSRF_TOKEN = secrets.token_urlsafe(24)

ROOT = os.path.expanduser(os.environ.get("SONGAPP_OUT", "~/Music"))
DATA_DIR = os.path.expanduser(os.environ.get("SONGAPP_DATA", "~/.songapp4"))
DB_PATH = os.path.join(DATA_DIR, "index.db")

MAX_INPUT_LINES = 100
MAX_ITEMS = 100
MAX_POST_BYTES = 256 * 1024  # 256 KB
MAX_FILENAME_LEN = 180
WORKERS = max(1, min(8, int(os.environ.get("SONGAPP_WORKERS", "5"))))

COOKIES = os.environ.get("SONGAPP_COOKIES", "")
SPOTIFY_CLIENT_ID = os.environ.get("SPOTIFY_CLIENT_ID", "")
SPOTIFY_CLIENT_SECRET = os.environ.get("SPOTIFY_CLIENT_SECRET", "")

YTDLP = [sys.executable, "-m", "yt_dlp"] if importlib.util.find_spec("yt_dlp") else ["yt-dlp"]
SPOTDL = [sys.executable, "-m", "spotdl"] if importlib.util.find_spec("spotdl") else ["spotdl"]
JSARGS = [] if shutil.which("deno") else (["--js-runtimes", "node"] if shutil.which("node") else [])
SP_KEYS = (
    ["--client-id", SPOTIFY_CLIENT_ID, "--client-secret", SPOTIFY_CLIENT_SECRET]
    if SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET
    else []
)

BAD_TITLE_RE = re.compile(r"\b(live|slowed|reverb|karaoke|8d|nightcore)\b", re.I)
SPOTIFY_RE = re.compile(r"open\.spotify\.com/(?:intl-[a-z]+/)?(track|album|playlist)/([A-Za-z0-9]+)", re.I)
INSTAGRAM_RE = re.compile(r"(?:www\.)?instagram\.com/(?:reel|reels|p|tv|audio)/", re.I)
STREAMING_META_HOSTS = (
    "music.apple.com",
    "itunes.apple.com",
    "tidal.com",
    "listen.tidal.com",
    "music.amazon.",
    "deezer.com",
    "www.deezer.com",
    "jiosaavn.com",
    "www.jiosaavn.com",
    "gaana.com",
    "www.shazam.com",
    "shazam.com",
)
SHORT_LINK_HOSTS = (
    "share.google",
    "g.co",
    "goo.gl",
    "spotify.link",
    "spoti.fi",
    "amzn.to",
    "bit.ly",
    "tinyurl.com",
    "t.co",
    "rb.gy",
    "shorturl.at",
    "lnkd.in",
)
YOUTUBE_ID_RE = re.compile(
    r"(?:youtube\.com/(?:watch\?(?:.*&)?v=|shorts/|embed/)|youtu\.be/|music\.youtube\.com/watch\?(?:.*&)?v=)([\w-]{11})"
)
TRANSIENT_RE = re.compile(r"HTTP Error (403|429|5\d\d)|timed out|connection|temporar|reset by peer", re.I)
PCT_RE = re.compile(r"(\d+(?:\.\d+)?)%")
ANSI_RE = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")


def sanitize_filename(name: str, max_len: int = MAX_FILENAME_LEN) -> str:
    """Strip unsafe filesystem characters and control chars, capping length."""
    cleaned = re.sub(r"[\x00-\x1f\x7f]", "", str(name or ""))
    cleaned = re.sub(r'[\\/:*?"<>|]', "", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" .")
    if len(cleaned) > max_len:
        cleaned = cleaned[:max_len].rstrip(" .")
    return cleaned or "track"


def sanitize_folder(name: str) -> str:
    """Sanitize a target folder name inside ROOT."""
    cleaned = re.sub(r"[^\w \-+]", "", str(name or "")).strip(" .")
    if not cleaned or cleaned in (".", ".."):
        return "Song Downloads"
    return cleaned[:80]
