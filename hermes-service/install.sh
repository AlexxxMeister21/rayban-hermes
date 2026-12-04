#!/usr/bin/env bash
# Installs the glasses bridge as a user service and prints the pairing data.
# Usage: bash hermes-service/install.sh [--start]
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TRADING_DIR="${TRADING_DIR:-/root/trading}"
BUN_BIN="${BUN_BIN:-$HOME/.bun/bin/bun}"
HERMES_BIN="${HERMES_BIN:-/usr/local/lib/hermes-agent/venv/bin/hermes}"
UNIT_NAME="hermes-glasses.service"
UNIT_DIR="$HOME/.config/systemd/user"

echo "== prerequisites"
[[ -x "$BUN_BIN" ]] || { echo "ERROR: bun not found at $BUN_BIN"; exit 1; }
[[ -x "$HERMES_BIN" ]] || { echo "ERROR: hermes not found at $HERMES_BIN"; exit 1; }
[[ -f "$REPO_DIR/channel/server.ts" ]] || { echo "ERROR: run this from the repo"; exit 1; }

echo "== dependencies"
(cd "$REPO_DIR/channel" && "$BUN_BIN" install --frozen-lockfile >/dev/null)

echo "== unit -> $UNIT_DIR/$UNIT_NAME"
mkdir -p "$UNIT_DIR"
sed "s#/root/proyectos/rayban-hermes#$REPO_DIR#g; s#/root/.bun/bin/bun#$BUN_BIN#g; s#/usr/local/lib/hermes-agent/venv/bin/hermes#$HERMES_BIN#g" \
  "$REPO_DIR/hermes-service/$UNIT_NAME" > "$UNIT_DIR/$UNIT_NAME"

echo "== vigia (avisos en vivo)"
sed "s#/root/trading#$TRADING_DIR#g" "$REPO_DIR/hermes-service/vigia.service" > "$UNIT_DIR/vigia.service"
cp "$REPO_DIR/hermes-service/vigia.timer" "$UNIT_DIR/vigia.timer"

systemctl --user daemon-reload
systemctl --user enable "$UNIT_NAME" >/dev/null
systemctl --user enable --now vigia.timer >/dev/null

if [[ "${1:-}" == "--start" ]]; then
  systemctl --user restart "$UNIT_NAME"
  sleep 2
  systemctl --user --no-pager status "$UNIT_NAME" | head -12
fi

echo
echo "== pairing data (type it into the iPhone app: Settings -> connection)"
TOKEN_FILE="$HOME/.claude/channels/raybanclaude/.channel-token"
HOST_IP="$(tailscale ip -4 2>/dev/null | head -1 || true)"
[[ -n "$HOST_IP" ]] || HOST_IP="$(hostname -I | awk '{print $1}')"
echo "home    : $HOST_IP:18790"
echo "on the go: $HOST_IP:18790"
echo "token   : $(cat "$TOKEN_FILE" 2>/dev/null || echo '(created on first start)')"
echo
echo "health  : curl -s http://127.0.0.1:18790/health"
