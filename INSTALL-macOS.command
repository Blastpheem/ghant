#!/bin/bash
# Double-click this once (right-click > Open the first time if macOS warns you).
# It puts a "Ghant" app icon on your Desktop.
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
echo ""
echo "Installing Ghant from: $ROOT"

PY=""
for c in /opt/homebrew/bin/python3 /usr/local/bin/python3 /Library/Frameworks/Python.framework/Versions/Current/bin/python3 "$(command -v python3 || true)"; do
  [ -n "$c" ] && [ -x "$c" ] || continue
  if "$c" -c 'import sys; sys.exit(0 if sys.version_info >= (3,9) else 1)' 2>/dev/null; then PY="$c"; break; fi
done
if [ -z "$PY" ]; then
  echo "Python 3.9+ not found. Install it from https://www.python.org/downloads/ (or: brew install python), then run this again."
  open "https://www.python.org/downloads/macos/" || true
  read -r -p "Press Return to close." _; exit 1
fi
echo "Using Python: $PY"

DATA_DIR="$("$PY" -c "import sys; sys.path.insert(0, '$ROOT'); from ghant.icons import ensure_icons; ensure_icons(); from ghant.storage import Workspace; print(Workspace().ensure().data_dir)")"
echo "Charts will be saved locally in: $DATA_DIR"

APP="$HOME/Desktop/Ghant.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

cat > "$APP/Contents/MacOS/Ghant" <<EOF
#!/bin/bash
ROOT="$ROOT"
PY="$PY"
[ -x "\$PY" ] || PY="\$(command -v python3)"
exec "\$PY" "\$ROOT/ghant.pyw" >> "\$HOME/Library/Logs/Ghant.log" 2>&1
EOF
chmod +x "$APP/Contents/MacOS/Ghant"

cat > "$APP/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Ghant</string>
  <key>CFBundleDisplayName</key><string>Ghant</string>
  <key>CFBundleIdentifier</key><string>local.ghant.app</string>
  <key>CFBundleExecutable</key><string>Ghant</string>
  <key>CFBundleIconFile</key><string>ghant</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1.0.0</string>
  <key>LSUIElement</key><true/>
</dict></plist>
EOF

# icon
if command -v iconutil >/dev/null && command -v sips >/dev/null; then
  SET="$(mktemp -d)/ghant.iconset"; mkdir -p "$SET"
  for s in 16 32 128 256 512; do
    sips -z $s $s "$ROOT/assets/icon-512.png" --out "$SET/icon_${s}x${s}.png" >/dev/null
    d=$((s*2)); [ $d -le 512 ] && sips -z $d $d "$ROOT/assets/icon-512.png" --out "$SET/icon_${s}x${s}@2x.png" >/dev/null
  done
  iconutil -c icns "$SET" -o "$APP/Contents/Resources/ghant.icns" || true
fi
xattr -dr com.apple.quarantine "$APP" 2>/dev/null || true
touch "$APP"

echo ""
echo "Done! Double-click 'Ghant' on your Desktop to start."
read -r -p "Launch Ghant now? [Y/n] " a
if [ -z "$a" ] || [[ "$a" =~ ^[Yy] ]]; then open "$APP"; fi
