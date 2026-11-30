#!/usr/bin/env bash
# Run once:  bash install-linux.sh
# Puts a "Ghant" launcher on your desktop and in your applications menu.
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
PY="$(command -v python3 || true)"
if [ -z "$PY" ] || ! "$PY" -c 'import sys; sys.exit(0 if sys.version_info >= (3,9) else 1)'; then
  echo "Python 3.9+ is required (e.g. sudo apt install python3)."; exit 1
fi

DATA_DIR="$("$PY" -c "import sys; sys.path.insert(0, '$ROOT'); from ghant.icons import ensure_icons; ensure_icons(); from ghant.storage import Workspace; print(Workspace().ensure().data_dir)")"
echo "Charts will be saved locally in: $DATA_DIR"

ENTRY="[Desktop Entry]
Type=Application
Name=Ghant
Comment=Gantt charts (saved locally)
Exec=\"$PY\" \"$ROOT/ghant.pyw\"
Path=$ROOT
Icon=$ROOT/assets/icon-512.png
Terminal=false
Categories=Office;ProjectManagement;"

DESK="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
mkdir -p "$DESK" "$HOME/.local/share/applications"
for f in "$DESK/ghant.desktop" "$HOME/.local/share/applications/ghant.desktop"; do
  printf '%s\n' "$ENTRY" > "$f"; chmod +x "$f"
  gio set "$f" metadata::trusted true 2>/dev/null || true
  echo "Created: $f"
done
echo "Done! Double-click 'Ghant' on your desktop to start."
