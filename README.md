# SONGAPP 4 — Universal TWO DECK 320K Song Fetcher

Personal macOS web app + phone-LAN player that fetches **320 kbps CBR MP3** audio from song names or links across YouTube, YouTube Music, Spotify, Instagram Reels, Apple Music, SoundCloud, Bandcamp, Google Share links, and 1,000+ `yt-dlp` sites—with **Mac-wide duplicate prevention**.

## Features
- **Universal Link Support:**
  - **YouTube & YouTube Music:** Single tracks, playlists, and channels.
  - **Spotify:** Fast public track, album, and playlist extraction.
  - **Instagram:** Reels, posts, and audio links (supports `SONGAPP_COOKIES` for login-gated links).
  - **Streaming Metadata Bridge:** Apple Music, Tidal, Amazon Music, Deezer, JioSaavn, Gaana, and Shazam links resolve track metadata and fetch 320 kbps audio.
  - **Short / Share Links & Webpages:** Unwraps `share.google`, `spotify.link`, `bit.ly`, `tinyurl.com`, `t.co`, etc.
- **Mac-Wide Duplicate Guard:** SQLite index (`~/.songapp4/index.db`) + `~/Music` scan + macOS Spotlight (`mdfind`) prevents downloading the same song twice anywhere on your Mac. Self-heals if you delete a track.
- **320 kbps CBR Output & Atomic Writes:** Forces `ffmpeg -b:a 320k -ar 44100` with embedded cover art and metadata, staged atomically and merged non-destructively into `.m3u` playlists.
- **Hardened Local & Phone-LAN Server:** Per-session CSRF token, `Origin` validation, SSRF protection on link expansion, 256 KB request cap, `HttpOnly; SameSite=Strict` LAN cookies, and `realpath` traversal/symlink checks.

## Setup & Usage (macOS)
1. Double-click `install.command` once (installs Homebrew, Python 3.12, `ffmpeg`, `deno`, `ytmusicapi`, `yt-dlp`, `spotdl`).
2. Double-click `start.command` to launch at `http://localhost:8765`.
3. For phone/Wi-Fi/Tailscale access, double-click `start-for-phone.command` (run `fix-firewall.command` once if macOS Firewall blocks LAN connections).
4. Run `update.command` anytime to upgrade `yt-dlp`, `spotdl`, and `ytmusicapi`.

## Running Tests
```bash
./venv/bin/python3 -m unittest discover -s tests -t . -v
```
