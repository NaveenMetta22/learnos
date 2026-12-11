#!/bin/sh
# learnos launcher for macOS and Linux. It checks Node.js, installs what is missing,
# makes a "learnos" launcher on your desktop the first time, starts the app and opens your browser.
cd "$(dirname "$0")" || exit 1
HERE="$(pwd)"

need_node() {
  echo "$1"
  echo "Install the LTS version of Node.js from https://nodejs.org , then start learnos again."
  case "$(uname -s)" in
    Darwin) open "https://nodejs.org/en/download" 2>/dev/null ;;
    *) command -v xdg-open >/dev/null 2>&1 && xdg-open "https://nodejs.org/en/download" >/dev/null 2>&1 ;;
  esac
  exit 1
}

command -v node >/dev/null 2>&1 || need_node "Node.js is not installed. learnos needs it to run on your computer."
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)" || need_node "Your Node.js is too old. learnos needs version 22.18 or newer."

if [ ! -d node_modules/express ] || ! cmp -s package-lock.json node_modules/.lock-stamp; then
  echo "Installing learnos (first run or after an update). This takes a minute..."
  npm install || { echo "Install failed. Check your internet connection and try again."; exit 1; }
  cp package-lock.json node_modules/.lock-stamp
fi

if [ ! -f .desktop-shortcut-made ] && [ -d "$HOME/Desktop" ]; then
  case "$(uname -s)" in
    Darwin)
      printf '#!/bin/sh\ncd "%s" && exec sh ./start-mac-linux.sh\n' "$HERE" > "$HOME/Desktop/learnos.command" &&
        chmod +x "$HOME/Desktop/learnos.command" && touch .desktop-shortcut-made &&
        echo "A \"learnos\" launcher is now on your desktop. Use it next time." ;;
    *)
      printf '[Desktop Entry]\nType=Application\nName=learnos\nComment=Start learnos\nExec=sh -c "cd \\"%s\\" && ./start-mac-linux.sh"\nTerminal=true\n' "$HERE" > "$HOME/Desktop/learnos.desktop" &&
        chmod +x "$HOME/Desktop/learnos.desktop" && touch .desktop-shortcut-made &&
        echo "A \"learnos\" launcher is now on your desktop (you may need to right-click it and choose Allow Launching)." ;;
  esac
fi

echo "Starting learnos. Your browser opens by itself. Keep this window open; close it or press Ctrl+C to stop learnos."
exec npm start
