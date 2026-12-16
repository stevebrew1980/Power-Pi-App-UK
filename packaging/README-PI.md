# VirtaPi — Raspberry Pi 400 Package & Installer

VirtaPi runs natively on **Raspberry Pi OS (64-bit `arm64` / 32-bit `armhf`)** with full support for **Pi IO HAT** relays (`pinctrl` / `gpioset`) and Chromium kiosk mode.

## 1. Direct Download from Website
Download the installer or self-contained bundles directly from your VirtaPi web portal:
- **One-line installer:**
  ```bash
  curl -fsSL "https://<your-site>/downloads/install.sh?raw=1" | bash
  ```
- **Debian / Raspberry Pi OS package (`.deb`):**
  ```bash
  curl -fsSL "https://<your-site>/downloads/virtapi.deb" -o virtapi.deb
  sudo apt update && sudo apt install -y ./virtapi.deb
  ```
- **Portable tar.gz bundle:**
  ```bash
  curl -fsSL "https://<your-site>/downloads/virtapi-pi.tar.gz" -o virtapi-pi.tar.gz
  mkdir -p virtapi && tar -xzf virtapi-pi.tar.gz -C virtapi
  cd virtapi && ./install.sh
  ```

## 2. Install from GitHub Repository
```bash
# Option A: One-line GitHub install
curl -fsSL https://raw.githubusercontent.com/<owner>/<repo>/main/install.sh | bash -s -- --github-repo <owner>/<repo>

# Option B: Clone and run locally
git clone https://github.com/<owner>/<repo>.git
cd <repo>
./install.sh
```

## 3. Build Packages Locally / CI
```bash
npm install
npm run build:pi            # Builds dist/ frontend + dist/server.cjs single-file backend
bash packaging/build-deb.sh # Outputs release-artifacts/virtapi_<version>_all.deb
```

## 4. Service & Uninstall
- View service logs: `sudo journalctl -u virtapi.service -f`
- Restart service: `sudo systemctl restart virtapi.service`
- Uninstall: `sudo ./packaging/uninstall.sh` (or `sudo apt remove virtapi` for `.deb` installs)
