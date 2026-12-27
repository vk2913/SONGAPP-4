#!/bin/bash
cd "$(dirname "$0")"
[ -x /opt/homebrew/bin/brew ] && eval "$(/opt/homebrew/bin/brew shellenv)"
if [ ! -d venv ]; then echo "Run install.command first"; read -p "Press Enter"; exit 1; fi
source venv/bin/activate
python3 app.py
