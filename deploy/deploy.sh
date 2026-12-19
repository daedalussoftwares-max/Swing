#!/usr/bin/env bash
# Build the API on this laptop, copy it to the server, restart, health-check.
#
#   HOST=ubuntu@1.2.3.4 DOMAIN=api.yourdomain.com bash deploy/deploy.sh
#   ARCH=amd64 ...   # x86 servers (Lightsail/DigitalOcean). Default arm64 (Oracle Ampere).
#
# Keeps the previous binary as swing-server.prev; roll back with:
#   ssh $HOST 'sudo cp /opt/swing/swing-server.prev /opt/swing/swing-server && sudo systemctl restart swing'
set -euo pipefail

HOST="${HOST:?set HOST=user@server-ip}"
DOMAIN="${DOMAIN:?set DOMAIN=api.yourdomain.com}"
ARCH="${ARCH:-arm64}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(git -C "$ROOT" describe --tags --always --dirty)"
OUT="$(mktemp -d)/swing-server"

if [ -n "$(git -C "$ROOT" status --porcelain)" ]; then
  echo "Uncommitted changes — commit first so the server runs a known version." >&2
  exit 1
fi

echo "1/4 tests"
(cd "$ROOT/backend/serving" && go vet ./... && go test ./... >/dev/null)

echo "2/4 build $VERSION for linux/$ARCH"
(cd "$ROOT/backend/serving" && GOOS=linux GOARCH="$ARCH" CGO_ENABLED=0 \
  go build -trimpath -ldflags "-s -w" -o "$OUT" .)

echo "3/4 upload + restart"
scp -q "$OUT" "$HOST:/tmp/swing-server.new"
ssh "$HOST" 'set -e
  sudo install -o swing -g swing -m 755 /tmp/swing-server.new /opt/swing/swing-server.new
  [ -f /opt/swing/swing-server ] && sudo cp /opt/swing/swing-server /opt/swing/swing-server.prev || true
  sudo mv /opt/swing/swing-server.new /opt/swing/swing-server
  sudo systemctl restart swing'

echo "4/4 health check"
for i in $(seq 1 20); do
  if curl -fsS "https://$DOMAIN/health" >/dev/null 2>&1; then
    echo "OK  $VERSION is live at https://$DOMAIN"
    exit 0
  fi
  sleep 2
done
echo "FAIL  /health not answering — check: ssh $HOST 'journalctl -u swing -n 50'" >&2
exit 1
