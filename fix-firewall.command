#!/bin/bash
# Lets Python accept connections from your phone (asks for your Mac password once)
cd "$(dirname "$0")"
source venv/bin/activate
PY="$(python3 -c 'import sys;print(sys.base_prefix)')/Resources/Python.app/Contents/MacOS/Python"
[ -x "$PY" ] || PY="$(python3 -c 'import os,sys;print(os.path.realpath(sys.executable))')"
echo "Allowing: $PY"
sudo /usr/libexec/ApplicationFirewall/socketfilterfw --add "$PY"
sudo /usr/libexec/ApplicationFirewall/socketfilterfw --unblockapp "$PY"
echo ""
echo "Done. Now close the app and run start-for-phone.command again."
read -p "Press Enter to close"
