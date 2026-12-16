#!/usr/bin/env bash
set -euo pipefail

# Build a self-contained Debian/Raspberry Pi OS (.deb) package for VirtaPi.
# Architecture is "all" because VirtaPi runs on pure Node.js + bundled JS
# (compatible with Raspberry Pi 400 arm64, Raspberry Pi OS armhf, and amd64).

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${1:-${ROOT_DIR}/release-artifacts}"

VERSION="$(node -e "const p=require('${ROOT_DIR}/package.json'); console.log(p.version && p.version !== '0.0.0' ? p.version : '1.0.0')")"
PKG_NAME="virtapi"
ARCH="all"
DEB_FILE="${OUT_DIR}/${PKG_NAME}_${VERSION}_${ARCH}.deb"

command -v dpkg-deb >/dev/null 2>&1 || {
  echo "dpkg-deb is required to build a .deb package." >&2
  exit 1
}

cd "${ROOT_DIR}"
if [[ ! -f "${ROOT_DIR}/dist/index.html" || ! -f "${ROOT_DIR}/dist/server.cjs" ]]; then
  npm run build:pi
fi

STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "${STAGE_DIR}"' EXIT

mkdir -p \
  "${STAGE_DIR}/DEBIAN" \
  "${STAGE_DIR}/opt/virtapi/dist" \
  "${STAGE_DIR}/opt/virtapi/packaging" \
  "${STAGE_DIR}/lib/systemd/system" \
  "${STAGE_DIR}/usr/share/applications"

cp -R "${ROOT_DIR}/dist/." "${STAGE_DIR}/opt/virtapi/dist/"
cp "${ROOT_DIR}/package.json" "${STAGE_DIR}/opt/virtapi/package.json"
cp "${ROOT_DIR}/.env.example" "${STAGE_DIR}/opt/virtapi/.env.example"
if [[ -f "${ROOT_DIR}/firebase-applet-config.json" ]]; then
  cp "${ROOT_DIR}/firebase-applet-config.json" "${STAGE_DIR}/opt/virtapi/firebase-applet-config.json"
fi
cp "${ROOT_DIR}/install.sh" "${STAGE_DIR}/opt/virtapi/install.sh"
cp -R "${ROOT_DIR}/packaging/." "${STAGE_DIR}/opt/virtapi/packaging/"

cp "${ROOT_DIR}/packaging/virtapi.desktop" "${STAGE_DIR}/usr/share/applications/virtapi.desktop"

cat > "${STAGE_DIR}/lib/systemd/system/virtapi.service" <<'EOF'
[Unit]
Description=VirtaPi — Finland Spot Price & Pi IO HAT Controller
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=virtapi
WorkingDirectory=/opt/virtapi
EnvironmentFile=-/opt/virtapi/.env
Environment=NODE_ENV=production
Environment=PORT=3000
ExecStart=/usr/bin/node /opt/virtapi/dist/server.cjs
Restart=always
RestartSec=5
NoNewPrivileges=true
SupplementaryGroups=gpio

[Install]
WantedBy=multi-user.target
EOF

INSTALLED_KB="$(du -sk "${STAGE_DIR}/opt/virtapi" | awk '{print $1}')"

cat > "${STAGE_DIR}/DEBIAN/control" <<EOF
Package: ${PKG_NAME}
Version: ${VERSION}
Section: utils
Priority: optional
Architecture: ${ARCH}
Installed-Size: ${INSTALLED_KB}
Depends: nodejs (>= 20), gpiod
Maintainer: VirtaPi Maintainers <noreply@virtapi.local>
Description: Finland electricity price planner and Raspberry Pi IO HAT controller
 Runs locally on Raspberry Pi 400 (Raspberry Pi OS 64-bit / 32-bit) to schedule
 household appliances into low-priced hours and switch Pi IO HAT relay circuits.
EOF

cat > "${STAGE_DIR}/DEBIAN/postinst" <<'EOF'
#!/usr/bin/env bash
set -e

if ! id -u virtapi >/dev/null 2>&1; then
  useradd --system --home /opt/virtapi --shell /usr/sbin/nologin virtapi || true
fi

if getent group gpio >/dev/null 2>&1; then
  usermod -aG gpio virtapi || true
fi

if [ ! -f /opt/virtapi/.env ]; then
  cat > /opt/virtapi/.env <<'ENVEOF'
PORT=3000
NODE_ENV=production
ENVEOF
fi

chown -R virtapi:virtapi /opt/virtapi
chmod +x /opt/virtapi/install.sh /opt/virtapi/packaging/virtapi-kiosk.sh /opt/virtapi/packaging/uninstall.sh || true

if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  systemctl daemon-reload || true
  systemctl enable --now virtapi.service || true
fi
EOF

cat > "${STAGE_DIR}/DEBIAN/prerm" <<'EOF'
#!/usr/bin/env bash
set -e
if [ "$1" = "remove" ] && command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  systemctl stop virtapi.service || true
  systemctl disable virtapi.service || true
fi
EOF

cat > "${STAGE_DIR}/DEBIAN/postrm" <<'EOF'
#!/usr/bin/env bash
set -e
if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  systemctl daemon-reload || true
fi
EOF

chmod 0755 \
  "${STAGE_DIR}/DEBIAN/postinst" \
  "${STAGE_DIR}/DEBIAN/prerm" \
  "${STAGE_DIR}/DEBIAN/postrm" \
  "${STAGE_DIR}/opt/virtapi/install.sh" \
  "${STAGE_DIR}/opt/virtapi/packaging/virtapi-kiosk.sh" \
  "${STAGE_DIR}/opt/virtapi/packaging/uninstall.sh"

mkdir -p "${OUT_DIR}"
dpkg-deb --build --root-owner-group "${STAGE_DIR}" "${DEB_FILE}" >/dev/null
echo "${DEB_FILE}"
