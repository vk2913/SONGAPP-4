#!/bin/bash
# Creates a clean, short https:// link for SHRIZZ so anyone can open it in any browser (Ctrl+C to stop)
cd "$(dirname "$0")"
[ -x /opt/homebrew/bin/brew ] && eval "$(/opt/homebrew/bin/brew shellenv)"
if [ ! -d venv ]; then echo "Run install.command first"; read -p "Press Enter"; exit 1; fi
if ! command -v cloudflared >/dev/null; then
  echo "Installing cloudflared (one-time)..."
  brew install cloudflared || { echo "Failed to install cloudflared"; read -p "Press Enter"; exit 1; }
fi

source venv/bin/activate
export SONGAPP_KEY="$(python3 -c 'import secrets; print(secrets.token_hex(4))')"
export SONGAPP_LAN=1
export SONGAPP_NO_BROWSER=1
PORT="${SONGAPP_PORT:-8765}"

python3 app.py >/tmp/shrizz_server.log 2>&1 &
SRV_PID=$!
trap 'kill $SRV_PID 2>/dev/null || true' EXIT

sleep 1
echo "Starting public link for SHRIZZ..."
echo "Keep this window open while sharing. Press Ctrl+C to stop."
echo ""

cloudflared tunnel --url "http://127.0.0.1:${PORT}" 2>&1 | while IFS= read -r line; do
  if [[ "$line" =~ (https://[a-zA-Z0-9-]+\.trycloudflare\.com) ]]; then
    FULL="${BASH_REMATCH[1]}/?key=${SONGAPP_KEY}"
    SHORT="$(python3 -c "import urllib.request, urllib.parse, sys; req=urllib.request.Request('https://tinyurl.com/api-create.php?url='+urllib.parse.quote(sys.argv[1], safe=''), headers={'User-Agent':'curl/8.0'}); print(urllib.request.urlopen(req, timeout=6).read().decode().strip())" "$FULL" 2>/dev/null)"
    echo "============================================================"
    if [[ "$SHORT" == https://* ]]; then
      echo "SHARE THIS LINK (opens in any browser):"
      echo "  ${SHORT}"
    else
      echo "SHARE THIS LINK:"
      echo "  ${FULL}"
    fi
    echo "============================================================"
    echo ""
  fi
done
