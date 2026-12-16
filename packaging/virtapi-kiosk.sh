#!/usr/bin/env bash
set -euo pipefail

URL="${1:-http://127.0.0.1:3000}"
HEALTH_URL="${URL%/}/api/health"

# Wait up to 30 seconds for VirtaPi local server to become ready on boot
for _ in $(seq 1 30); do
  if curl -fsS "$HEALTH_URL" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

BROWSER=""
if command -v chromium-browser >/dev/null 2>&1; then
  BROWSER="chromium-browser"
elif command -v chromium >/dev/null 2>&1; then
  BROWSER="chromium"
else
  echo "Chromium is not installed." >&2
  exit 1
fi

exec "$BROWSER" \
  --kiosk \
  --noerrdialogs \
  --disable-infobars \
  --no-first-run \
  --check-for-update-interval=31536000 \
  "$URL"
