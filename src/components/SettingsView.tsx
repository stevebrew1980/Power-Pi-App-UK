import { Check, Copy, Download, Github, Globe, RotateCcw, Terminal } from 'lucide-react';
import { useState } from 'react';
import type { TariffSettings } from '../types';

interface SettingsViewProps {
  tariff: TariffSettings;
  onUpdateTariff: (next: TariffSettings) => void;
  onResetDefaults: () => void;
}

export function SettingsView({ tariff, onUpdateTariff, onResetDefaults }: SettingsViewProps) {
  const [copiedKey, setCopiedKey] = useState<'website' | 'github' | null>(null);
  const [installSource, setInstallSource] = useState<'website' | 'github'>('website');
  const [githubRepo, setGithubRepo] = useState('your-org/virtapi');

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-virtapi-site.example';
  const cleanRepo = githubRepo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '') || 'your-org/virtapi';

  const websiteCommands = `# 1. One-line install from this website (installs Node 22, systemd & kiosk)
curl -fsSL "${origin}/downloads/install.sh?raw=1" | bash

# 2. Or install the Debian/Raspberry Pi OS .deb package directly
curl -fsSL "${origin}/downloads/virtapi.deb" -o virtapi.deb
sudo apt update && sudo apt install -y ./virtapi.deb`;

  const githubCommands = `# 1. One-line install directly from your GitHub repository
curl -fsSL "https://raw.githubusercontent.com/${cleanRepo}/main/install.sh" | bash -s -- --github-repo ${cleanRepo}

# 2. Or clone, build, and install locally on Raspberry Pi 400
git clone https://github.com/${cleanRepo}.git
cd ${cleanRepo.split('/').pop() || 'virtapi'}
./install.sh`;

  const activeCommands = installSource === 'website' ? websiteCommands : githubCommands;

  const handleCopy = async (key: 'website' | 'github', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Clipboard fallback ignored if blocked
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: UK Tariff & Main Fuse Settings */}
      <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              UK Tariff & Main Fuse Parameters
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Customize UK domestic VAT, supplier margin, network/unit levies, and main fuse capacity
            </p>
          </div>
          <button
            type="button"
            onClick={onResetDefaults}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Defaults
          </button>
        </div>

        <div className="p-5 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="vat-rate"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                UK Domestic VAT (%)
              </label>
              <input
                id="vat-rate"
                type="number"
                step="0.1"
                min="0"
                max="50"
                value={tariff.vatPercent}
                onChange={(e) =>
                  onUpdateTariff({ ...tariff, vatPercent: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="retailer-margin"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Supplier Margin (p/kWh)
              </label>
              <input
                id="retailer-margin"
                type="number"
                step="0.05"
                min="0"
                max="10"
                value={tariff.retailerMarginCents}
                onChange={(e) =>
                  onUpdateTariff({
                    ...tariff,
                    retailerMarginCents: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="grid-transfer"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                DNO Distribution & Network Levies (p/kWh)
              </label>
              <input
                id="grid-transfer"
                type="number"
                step="0.1"
                min="0"
                max="30"
                value={tariff.gridTransferAndTaxCents}
                onChange={(e) =>
                  onUpdateTariff({
                    ...tariff,
                    gridTransferAndTaxCents: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="fuse-limit"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Main Fuse Capacity (kW)
              </label>
              <select
                id="fuse-limit"
                value={tariff.mainFuseLimitKw}
                onChange={(e) =>
                  onUpdateTariff({ ...tariff, mainFuseLimitKw: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              >
                <option value={13.8}>1 × 60A (13.8 kW · UK Flat / Small Home)</option>
                <option value={18.4}>1 × 80A (18.4 kW · UK Semi-Detached)</option>
                <option value={23.0}>1 × 100A (23.0 kW · Standard UK House)</option>
                <option value={41.5}>3 × 60A (41.5 kW · 3-Phase Workshop)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="low-threshold"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Low Price Threshold (p/kWh)
              </label>
              <input
                id="low-threshold"
                type="number"
                step="0.5"
                value={tariff.lowThresholdCents}
                onChange={(e) =>
                  onUpdateTariff({ ...tariff, lowThresholdCents: Number(e.target.value) || 0 })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="peak-threshold"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Peak Price Threshold (p/kWh)
              </label>
              <input
                id="peak-threshold"
                type="number"
                step="0.5"
                value={tariff.peakThresholdCents}
                onChange={(e) =>
                  onUpdateTariff({ ...tariff, peakThresholdCents: Number(e.target.value) || 0 })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-6">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={tariff.includeVat}
                onChange={(e) => onUpdateTariff({ ...tariff, includeVat: e.target.checked })}
                className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
              />
              Include UK VAT ({tariff.vatPercent}%) in rates
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={tariff.includeGridFee}
                onChange={(e) => onUpdateTariff({ ...tariff, includeGridFee: e.target.checked })}
                className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
              />
              Include network & distribution levies ({tariff.gridTransferAndTaxCents.toFixed(2)}p)
            </label>
          </div>
        </div>
      </section>

      {/* Right: Raspberry Pi 400 Package & Installer */}
      <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Raspberry Pi 400 Package & Installer
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Direct website downloads and GitHub repository installer for Raspberry Pi OS (arm64 / armhf)
            </p>
          </div>
        </div>

        <div className="p-5 space-y-5 flex-1">
          {/* Direct Download Buttons */}
          <div>
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
              Direct Website Downloads
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <a
                href="/downloads/virtapi.deb"
                download="virtapi_1.0.0_all.deb"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Pi .deb Package
              </a>
              <a
                href="/downloads/virtapi-pi.tar.gz"
                download="virtapi-pi-1.0.0.tar.gz"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Bundle (.tar.gz)
              </a>
              <a
                href="/downloads/install.sh"
                download="install-virtapi.sh"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <Terminal className="w-3.5 h-3.5" />
                install.sh
              </a>
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
              ESP32 Consumer Unit DIN Firmware Variants
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <a
                href="/downloads/esp32-hybrid.tar.gz"
                download="virtapi-esp32-hybrid-1.0.0.tar.gz"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                ESP32 Hybrid
              </a>
              <a
                href="/downloads/esp32-standalone.tar.gz"
                download="virtapi-esp32-standalone-1.0.0.tar.gz"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                ESP32 Standalone
              </a>
              <a
                href="/downloads/esp32-esphome.yaml"
                download="virtapi-din-contactor.yaml"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                ESPHome YAML
              </a>
            </div>
          </div>

          {/* Source Switcher: Direct Website vs GitHub Repo */}
          <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex border border-slate-200 dark:border-slate-700 rounded-lg p-0.5 bg-slate-50 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => setInstallSource('website')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                    installSource === 'website'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  Direct Website
                </button>
                <button
                  type="button"
                  onClick={() => setInstallSource('github')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                    installSource === 'github'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                  }`}
                >
                  <Github className="w-3.5 h-3.5" />
                  GitHub Repo
                </button>
              </div>

              <button
                type="button"
                onClick={() => handleCopy(installSource, activeCommands)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {copiedKey === installSource ? (
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedKey === installSource ? 'Copied' : 'Copy Commands'}
              </button>
            </div>

            {installSource === 'github' ? (
              <div>
                <label
                  htmlFor="github-repo-slug"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  GitHub Repository (<span className="font-mono">owner/repo</span>)
                </label>
                <input
                  id="github-repo-slug"
                  type="text"
                  value={githubRepo}
                  onChange={(e) => setGithubRepo(e.target.value)}
                  placeholder="your-org/virtapi"
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>
            ) : null}

            <pre className="p-4 rounded-lg bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
              {activeCommands}
            </pre>
          </div>

          <div className="space-y-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            <p>
              <strong className="text-slate-900 dark:text-slate-200">What the installer configures:</strong>{' '}
              Installs Node.js 22 LTS and <span className="font-mono">gpiod</span> if missing, builds
              a standalone runtime, registers <span className="font-mono">virtapi.service</span> under{' '}
              <span className="font-mono">systemd</span> with <span className="font-mono">gpio</span>{' '}
              hardware access, and adds Chromium kiosk autostart.
            </p>
            <p>
              <strong className="text-slate-900 dark:text-slate-200">Offline-Ready Prices:</strong>{' '}
              VirtaPi runs completely without Nord Pool API access. Use <strong>Edit Day-Ahead</strong>{' '}
              to enter, paste, or upload CSV/JSON day-ahead prices, or load built-in UK seasonal profiles.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

