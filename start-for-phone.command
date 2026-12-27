#!/bin/bash
# Same app, but your phone (on the same Wi-Fi or Tailscale) can open it. Use the link printed below.
cd "$(dirname "$0")"
[ -x /opt/homebrew/bin/brew ] && eval "$(/opt/homebrew/bin/brew shellenv)"
if [ ! -d venv ]; then echo "Run install.command first"; read -p "Press Enter"; exit 1; fi
source venv/bin/activate
[ -f host.txt ] && export SONGAPP_HOST="$(tr -d ' \n' < host.txt)"
SONGAPP_LAN=1 python3 app.py
