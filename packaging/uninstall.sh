#!/usr/bin/env bash
set -euo pipefail

INSTALL_DIR="${1:-/opt/virtapi}"
TARGET_USER="${SUDO_USER:-$USER}"
TARGET_HOME="$(eval echo "~${TARGET_USER}")"

if command -v systemctl >/dev/null 2>&1; then
  sudo systemctl disable --now virtapi.service >/dev/null 2>&1 || true
  sudo rm -f /etc/systemd/system/virtapi.service
  sudo systemctl daemon-reload || true
fi

rm -f "${TARGET_HOME}/.config/autostart/virtapi-kiosk.desktop" "${TARGET_HOME}/Desktop/VirtaPi.desktop" || true
sudo rm -rf "${INSTALL_DIR}"

echo "VirtaPi uninstalled cleanly."
