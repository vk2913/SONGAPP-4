#!/bin/bash
# Creates a public https:// link so anyone can open SONGAPP 4 in any browser (press Ctrl+C to stop)
cd "$(dirname "$0")"
[ -x /opt/homebrew/bin/brew ] && eval "$(/opt/homebrew/bin/brew shellenv)"
if [ ! -d venv ]; then echo "Run install.command first"; read -p "Press Enter"; exit 1; fi
if ! command -v cloudflared >/dev/null; then
  echo "Installing cloudflared (one-time)..."
  brew install cloudflared || { echo "Failed to install cloudflared"; read -p "Press Enter"; exit 1; }
fi

source venv/bin/activate
export SONGAPP_KEY="$(python3 -c 'import secrets; print(secrets.token_urlsafe(12))')"
export SONGAPP_LAN=1
export SONGAPP_NO_BROWSER=1
PORT="${SONGAPP_PORT:-8765}"

python3 app.py >/tmp/songapp4_server.log 2>&1 &
SRV_PID=$!
trap 'kill $SRV_PID 2>/dev/null || true' EXIT

sleep 1
echo "Starting public link for SONGAPP 4..."
echo "Keep this window open while sharing. Press Ctrl+C to stop."
echo ""

cloudflared tunnel --url "http://127.0.0.1:${PORT}" 2>&1 | while IFS= read -r line; do
  if [[ "$line" =~ (https://[a-zA-Z0-9-]+\.trycloudflare\.com) ]]; then
    URL="${BASH_REMATCH[1]}"
    echo "============================================================"
    echo "SHARE THIS LINK (opens in any browser anywhere):"
    echo "  ${URL}/?key=${SONGAPP_KEY}"
    echo "============================================================"
    echo ""
  fi
done
