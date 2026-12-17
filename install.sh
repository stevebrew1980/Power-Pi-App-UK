#!/usr/bin/env bash
set -euo pipefail

# VirtaPi — Raspberry Pi 400 Installer
# Supports installation from:
#   1. A cloned GitHub repository or extracted tarball (./install.sh)
#   2. Direct website bundle URL (curl -fsSL https://<site>/downloads/install.sh?raw=1 | bash)
#   3. GitHub repository (VIRTAPI_REPO=owner/repo bash install.sh)

APP_NAME="virtapi"
INSTALL_DIR="${VIRTAPI_INSTALL_DIR:-/opt/virtapi}"
APP_PORT="${VIRTAPI_PORT:-3000}"
GITHUB_REPO="${VIRTAPI_REPO:-}"
GITHUB_BRANCH="${VIRTAPI_BRANCH:-main}"
TARBALL_URL="${VIRTAPI_TARBALL_URL:-}"
ENABLE_KIOSK="${VIRTAPI_KIOSK:-1}"
ENABLE_SERVICE="${VIRTAPI_SERVICE:-1}"
UNINSTALL_MODE=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dir)
      INSTALL_DIR="$2"
      shift 2
      ;;
    --port)
      APP_PORT="$2"
      shift 2
      ;;
    --github-repo)
      GITHUB_REPO="$2"
      shift 2
      ;;
    --branch)
      GITHUB_BRANCH="$2"
      shift 2
      ;;
    --tarball-url)
      TARBALL_URL="$2"
      shift 2
      ;;
    --no-kiosk)
      ENABLE_KIOSK=0
      shift
      ;;
    --no-service)
      ENABLE_SERVICE=0
      shift
      ;;
    --uninstall)
      UNINSTALL_MODE=1
      shift
      ;;
    -h|--help)
      cat <<EOF
VirtaPi Raspberry Pi 400 Installer

Usage:
  ./install.sh [options]
  curl -fsSL <installer-url> | bash -s -- [options]

Options:
  --dir <path>           Install directory (default: /opt/virtapi)
  --port <port>          HTTP port (default: 3000)
  --github-repo <o/r>    GitHub owner/repo to download source archive from
  --branch <branch>      GitHub branch or tag (default: main)
  --tarball-url <url>    Direct .tar.gz bundle URL
  --no-kiosk             Skip Chromium desktop kiosk autostart setup
  --no-service           Skip systemd service installation
  --uninstall            Remove VirtaPi service and files
EOF
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

log() {
  printf '\033[1;36m[VirtaPi]\033[0m %s\n' "$*"
}

warn() {
  printf '\033[1;33m[VirtaPi Warning]\033[0m %s\n' "$*" >&2
}

err() {
  printf '\033[1;31m[VirtaPi Error]\033[0m %s\n' "$*" >&2
  exit 1
}

if [[ "$EUID" -eq 0 ]]; then
  SUDO=""
  TARGET_USER="${SUDO_USER:-pi}"
else
  if ! command -v sudo >/dev/null 2>&1; then
    err "Please install sudo or run this installer as root."
  fi
  SUDO="sudo"
  TARGET_USER="${USER}"
fi

TARGET_HOME="$(eval echo "~${TARGET_USER}")"

if [[ "$UNINSTALL_MODE" -eq 1 ]]; then
  log "Removing VirtaPi..."
  if command -v systemctl >/dev/null 2>&1; then
    $SUDO systemctl disable --now "${APP_NAME}.service" >/dev/null 2>&1 || true
    $SUDO rm -f "/etc/systemd/system/${APP_NAME}.service"
    $SUDO systemctl daemon-reload || true
  fi
  rm -f "${TARGET_HOME}/.config/autostart/virtapi-kiosk.desktop" "${TARGET_HOME}/Desktop/VirtaPi.desktop" || true
  $SUDO rm -rf "${INSTALL_DIR}"
  log "VirtaPi removed."
  exit 0
fi

ARCH="$(uname -m)"
log "Detected architecture: ${ARCH} | Target user: ${TARGET_USER} | Install dir: ${INSTALL_DIR}"

if [[ "$ARCH" != "aarch64" && "$ARCH" != "armv7l" && "$ARCH" != "arm64" && "$ARCH" != "x86_64" ]]; then
  warn "Unrecognized architecture '${ARCH}'. Continuing anyway."
fi

install_system_packages() {
  if ! command -v apt-get >/dev/null 2>&1; then
    warn "apt-get not found; please ensure curl, tar, gpiod, and Node.js >= 20 are installed."
    return
  fi

  local missing=()
  for pkg in curl ca-certificates tar gpiod; do
    if ! dpkg -s "$pkg" >/dev/null 2>&1; then
      missing+=("$pkg")
    fi
  done

  if [[ "${#missing[@]}" -gt 0 ]]; then
    log "Installing system packages: ${missing[*]}"
    $SUDO apt-get update -qq
    $SUDO apt-get install -y --no-install-recommends "${missing[@]}"
  fi
}

ensure_nodejs() {
  local need_install=1
  if command -v node >/dev/null 2>&1; then
    local major
    major="$(node -v | sed -E 's/^v([0-9]+).*/\1/')"
    if [[ "$major" -ge 20 ]]; then
      need_install=0
      log "Node.js $(node -v) already installed."
    else
      warn "Node.js $(node -v) is older than v20. Upgrading to Node.js 22 LTS..."
    fi
  else
    log "Node.js not found. Installing Node.js 22 LTS..."
  fi

  if [[ "$need_install" -eq 1 ]]; then
    if command -v apt-get >/dev/null 2>&1; then
      curl -fsSL https://deb.nodesource.com/setup_22.x | $SUDO -E bash -
      $SUDO apt-get install -y nodejs
    else
      err "Automatic Node.js installation requires apt-get. Install Node.js 20+ manually and re-run."
    fi
  fi
}

install_system_packages
ensure_nodejs

SCRIPT_DIR=""
if [[ -n "${BASH_SOURCE[0]:-}" && -f "${BASH_SOURCE[0]}" ]]; then
  SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi

TMP_DIR="$(mktemp -d)"
cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

SOURCE_DIR=""
if [[ -n "$SCRIPT_DIR" && -f "${SCRIPT_DIR}/package.json" && -f "${SCRIPT_DIR}/server.ts" ]]; then
  log "Installing from local directory: ${SCRIPT_DIR}"
  SOURCE_DIR="${SCRIPT_DIR}"
else
  ARCHIVE_FILE="${TMP_DIR}/virtapi.tar.gz"
  if [[ -n "$TARBALL_URL" ]]; then
    log "Downloading VirtaPi bundle from ${TARBALL_URL}..."
    curl -fSL "$TARBALL_URL" -o "$ARCHIVE_FILE"
  elif [[ -n "$GITHUB_REPO" ]]; then
    ARCHIVE_URL="https://github.com/${GITHUB_REPO}/archive/refs/heads/${GITHUB_BRANCH}.tar.gz"
    log "Downloading VirtaPi from GitHub (${ARCHIVE_URL})..."
    curl -fSL "$ARCHIVE_URL" -o "$ARCHIVE_FILE"
  else
    err "No local source found and neither --tarball-url nor --github-repo was provided."
  fi

  mkdir -p "${TMP_DIR}/extracted"
  tar -xzf "$ARCHIVE_FILE" -C "${TMP_DIR}/extracted" --strip-components=1 2>/dev/null || {
    # Handle bundles without a top-level wrapper folder
    rm -rf "${TMP_DIR}/extracted"
    mkdir -p "${TMP_DIR}/extracted"
    tar -xzf "$ARCHIVE_FILE" -C "${TMP_DIR}/extracted"
  }

  if [[ -f "${TMP_DIR}/extracted/package.json" ]]; then
    SOURCE_DIR="${TMP_DIR}/extracted"
  else
    SUB_PKG="$(find "${TMP_DIR}/extracted" -maxdepth 2 -name package.json | head -n 1 || true)"
    if [[ -z "$SUB_PKG" ]]; then
      err "Downloaded archive does not contain package.json."
    fi
    SOURCE_DIR="$(dirname "$SUB_PKG")"
  fi
fi

log "Deploying files to ${INSTALL_DIR}..."
$SUDO mkdir -p "${INSTALL_DIR}"

# Preserve existing .env if upgrading
if [[ -f "${INSTALL_DIR}/.env" ]]; then
  cp "${INSTALL_DIR}/.env" "${TMP_DIR}/.env.backup"
fi

# Copy application files cleanly without copying dev node_modules or .git
tar -C "${SOURCE_DIR}" \
  --exclude='.git' \
  --exclude='node_modules' \
  --exclude='.env' \
  --exclude='*.deb' \
  -cf - . | $SUDO tar -C "${INSTALL_DIR}" -xf -

if [[ -f "${TMP_DIR}/.env.backup" ]]; then
  $SUDO mv "${TMP_DIR}/.env.backup" "${INSTALL_DIR}/.env"
elif [[ ! -f "${INSTALL_DIR}/.env" ]]; then
  $SUDO tee "${INSTALL_DIR}/.env" >/dev/null <<EOF
PORT=${APP_PORT}
NODE_ENV=production
EOF
fi

$SUDO chown -R "${TARGET_USER}:${TARGET_USER}" "${INSTALL_DIR}"

cd "${INSTALL_DIR}"

# If the archive already contains a pre-built dist/index.html and dist/server.cjs,
# skip heavy Vite compilation on Raspberry Pi!
if [[ -f "${INSTALL_DIR}/dist/index.html" && -f "${INSTALL_DIR}/dist/server.cjs" ]]; then
  log "Pre-built Raspberry Pi runtime found (dist/server.cjs + dist/index.html). Skipping full frontend compile."
else
  log "Installing npm dependencies and building VirtaPi for Raspberry Pi..."
  if [[ -f "${INSTALL_DIR}/package-lock.json" ]]; then
    npm ci --no-audit --no-fund
  else
    npm install --no-audit --no-fund
  fi
  npm run build:pi
fi

# Grant GPIO hardware group access if available on Raspberry Pi OS
if getent group gpio >/dev/null 2>&1; then
  $SUDO usermod -aG gpio "${TARGET_USER}" || true
fi

if [[ "$ENABLE_SERVICE" -eq 1 ]] && command -v systemctl >/dev/null 2>&1; then
  log "Installing systemd service (${APP_NAME}.service)..."
  NODE_BIN="$(command -v node)"
  if [[ -f "${INSTALL_DIR}/dist/server.cjs" ]]; then
    EXEC_CMD="${NODE_BIN} ${INSTALL_DIR}/dist/server.cjs"
  else
    EXEC_CMD="${NODE_BIN} ${INSTALL_DIR}/server.ts"
  fi

  $SUDO tee "/etc/systemd/system/${APP_NAME}.service" >/dev/null <<EOF
[Unit]
Description=VirtaPi — UK Spot Price & Pi IO HAT Controller
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${TARGET_USER}
WorkingDirectory=${INSTALL_DIR}
EnvironmentFile=-${INSTALL_DIR}/.env
Environment=NODE_ENV=production
Environment=PORT=${APP_PORT}
ExecStart=${EXEC_CMD}
Restart=always
RestartSec=5
NoNewPrivileges=true
SupplementaryGroups=gpio

[Install]
WantedBy=multi-user.target
EOF

  $SUDO systemctl daemon-reload
  $SUDO systemctl enable --now "${APP_NAME}.service"
fi

if [[ "$ENABLE_KIOSK" -eq 1 ]]; then
  if command -v chromium >/dev/null 2>&1 || command -v chromium-browser >/dev/null 2>&1; then
    log "Configuring Raspberry Pi Desktop Kiosk autostart..."
    $SUDO chmod +x "${INSTALL_DIR}/packaging/virtapi-kiosk.sh" || true
    mkdir -p "${TARGET_HOME}/.config/autostart"
    cat > "${TARGET_HOME}/.config/autostart/virtapi-kiosk.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=VirtaPi Kiosk
Comment=Launch VirtaPi Electricity & Relay Controller
Exec=${INSTALL_DIR}/packaging/virtapi-kiosk.sh http://127.0.0.1:${APP_PORT}
Terminal=false
Categories=Utility;
X-GNOME-Autostart-enabled=true
EOF
    if [[ -d "${TARGET_HOME}/Desktop" ]]; then
      cp "${TARGET_HOME}/.config/autostart/virtapi-kiosk.desktop" "${TARGET_HOME}/Desktop/VirtaPi.desktop"
      chmod +x "${TARGET_HOME}/Desktop/VirtaPi.desktop" || true
    fi
    $SUDO chown -R "${TARGET_USER}:${TARGET_USER}" "${TARGET_HOME}/.config/autostart" || true
  else
    log "Chromium not detected (headless setup); skipping desktop kiosk entry."
  fi
fi

LOCAL_HOST="$(hostname -s 2>/dev/null || echo raspberrypi)"
log "Installation complete!"
log "Web UI: http://localhost:${APP_PORT}  (LAN: http://${LOCAL_HOST}.local:${APP_PORT})"
if command -v systemctl >/dev/null 2>&1 && [[ "$ENABLE_SERVICE" -eq 1 ]]; then
  log "Check status: sudo systemctl status ${APP_NAME}.service"
fi
