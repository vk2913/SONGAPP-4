"""SONGAPP 4 — Universal TWO DECK 320K Song Fetcher."""
import os
import re
import shutil
import socket
import subprocess
import webbrowser

from songapp4.config import KEY, LAN, PORT, ROOT
from songapp4.dedup import DedupIndex
from songapp4.downloader import DownloadManager
from songapp4.library import LibraryManager
from songapp4.server import make_handler, run_server


def tailscale_ip() -> str | None:
    try:
        out = subprocess.run(["ifconfig"], capture_output=True, text=True, timeout=3).stdout
    except Exception:
        return None
    m = re.search(r"inet (100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+)", out)
    return m.group(1) if m else None


def lan_ip() -> str:
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except Exception:
        return "YOUR-COMPUTER-IP"
    finally:
        s.close()


def main() -> None:
    dedup = DedupIndex()
    dedup.sync_root()
    lib = LibraryManager(ROOT)
    dm = DownloadManager(dedup, lib, root_dir=ROOT)

    print("SONGAPP 4 — Universal TWO DECK 320K")
    print(f"Open http://localhost:{PORT}  (press Ctrl+C to stop)")
    if LAN:
        h = os.environ.get("SONGAPP_HOST") or lan_ip()
        print("\nPHONE MODE")
        print(f"  1) test on phone first: http://{h}:{PORT}/ping   (should say: SONGAPP 4 ok)")
        print(f"  2) then open:           http://{h}:{PORT}/?key={KEY}")
        ts = tailscale_ip()
        if ts:
            print(f"  anywhere (Tailscale):   http://{ts}:{PORT}/?key={KEY}")
        try:
            fw = subprocess.run(
                ["/usr/libexec/ApplicationFirewall/socketfilterfw", "--getglobalstate"],
                capture_output=True,
                text=True,
                timeout=3,
            ).stdout
            if "enabled" in fw.lower():
                print("  NOTE: macOS Firewall is ON. If the phone can't connect, run fix-firewall.command once.")
        except Exception:
            pass
        print()

    if not shutil.which("ffmpeg"):
        print("WARNING: ffmpeg not found. Run: brew install ffmpeg")
    if not (shutil.which("deno") or shutil.which("node")):
        print("WARNING: no JavaScript runtime found. Many downloads fail without one. Run: brew install deno")

    if os.environ.get("SONGAPP_NO_BROWSER") != "1":
        try:
            webbrowser.open(f"http://localhost:{PORT}")
        except Exception:
            pass

    handler = make_handler(dm, lib, dedup)
    run_server(PORT, LAN, handler)


if __name__ == "__main__":
    main()
