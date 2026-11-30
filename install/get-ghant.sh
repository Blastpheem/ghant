#!/usr/bin/env bash
# One-line installer / updater for macOS & Linux (no git needed):
#   curl -fsSL https://raw.githubusercontent.com/Blastpheem/ghant/main/install/get-ghant.sh | bash
#
# Downloads the latest Ghant into ~/.ghant-app and creates the desktop icon.
# Your charts live separately (~/Documents/Ghant) so updating never touches them.
set -e
REPO="Blastpheem/ghant"
DEST="$HOME/.ghant-app"
TMP="$(mktemp -d)"
echo "Downloading Ghant from github.com/$REPO ..."
curl -fsSL "https://github.com/$REPO/archive/refs/heads/main.tar.gz" | tar -xz -C "$TMP"
rm -rf "$DEST"
mv "$TMP"/*/ "$DEST"
rm -rf "$TMP"
chmod +x "$DEST"/INSTALL-macOS.command "$DEST"/install-linux.sh
if [ "$(uname)" = "Darwin" ]; then
  bash "$DEST/INSTALL-macOS.command" < /dev/tty
else
  bash "$DEST/install-linux.sh"
fi
