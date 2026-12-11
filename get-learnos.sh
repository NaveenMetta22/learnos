#!/bin/sh
# One-file installer for macOS and Linux. Save it, then run: sh get-learnos.sh
# It downloads learnos into ~/learnos, then runs the launcher, which checks Node.js, installs learnos,
# puts a "learnos" launcher on your desktop and opens the app.
# The maintainer sets REPO below to the GitHub address before publishing.
REPO="https://github.com/NaveenMetta22/learnos"
DEST="$HOME/learnos"

if [ ! -f "$DEST/start-mac-linux.sh" ]; then
  if [ -e "$DEST" ]; then
    echo "$DEST already exists but is not learnos. Nothing was changed."
    echo "Rename or remove that folder yourself, then run this again."
    exit 1
  fi
  command -v curl >/dev/null 2>&1 || { echo "curl is needed to download learnos."; exit 1; }
  command -v unzip >/dev/null 2>&1 || { echo "unzip is needed to unpack learnos."; exit 1; }
  echo "Downloading learnos into $DEST ..."
  TMP="$(mktemp -d)" || exit 1
  curl -fsSL "$REPO/archive/refs/heads/main.zip" -o "$TMP/learnos.zip" || { echo "Download failed. Check your internet connection."; rm -rf "$TMP"; exit 1; }
  unzip -q "$TMP/learnos.zip" -d "$TMP/x" || { echo "Unpacking failed."; rm -rf "$TMP"; exit 1; }
  mv "$TMP/x/"* "$DEST" || { rm -rf "$TMP"; exit 1; }
  rm -rf "$TMP"
  chmod +x "$DEST/start-mac-linux.sh" "$DEST/start-mac.command" 2>/dev/null
fi

exec sh "$DEST/start-mac-linux.sh"
