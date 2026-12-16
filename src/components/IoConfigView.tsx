import {
  Check,
  Copy,
  Cpu,
  Download,
  KeyRound,
  Power,
  PowerOff,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type {
  Appliance,
  AppliancePlan,
  ControllerPlatform,
  Esp32FirmwareVariant,
  IoConfig,
  IoHatProfileId,
  IoStatusResponse,
  PlanTier,
  RelayChannelConfig,
  RelayContactType,
  RelayLogicPolarity,
  RelayOverrideMode,
} from '../types';
import {
  ESP32_DIN_PRESETS,
  ESP32_SAFE_GPIO_PINS,
  IO_HAT_PRESETS,
  RASPBERRY_PI_SAFE_GPIO_PINS,
  buildChannelsFromPreset,
  getBoardPinForBcm,
} from '../utils/ioPresets';
import { formatUkClock } from '../utils/pricing';

interface IoConfigViewProps {
  ioConfig: IoConfig;
  ioStatus: IoStatusResponse | null;
  appliances: Appliance[];
  plans: AppliancePlan[];
  planTier: PlanTier;
  syncingIo: boolean;
  onUpdateIoConfig: (next: IoConfig) => void;
  onAssignApplianceChannel: (applianceId: string | null, channelNumber: number) => void;
  onManualChannelToggle: (channel: RelayChannelConfig, targetEnergized: boolean) => void;
  onSyncNow: () => void;
  onAllOff: () => void;
  onGetAuthToken: () => Promise<string | null>;
  onPublishEsp32Schedule: (mac: string) => Promise<{ ok: boolean; message: string }>;
}

export function IoConfigView({
  ioConfig,
  ioStatus,
  appliances,
  plans,
  planTier,
  syncingIo,
  onUpdateIoConfig,
  onAssignApplianceChannel,
  onManualChannelToggle,
  onSyncNow,
  onAllOff,
  onGetAuthToken,
  onPublishEsp32Schedule,
}: IoConfigViewProps) {
  const platform: ControllerPlatform = ioConfig.controllerPlatform ?? 'raspberry-pi';
  const esp32Variant: Esp32FirmwareVariant = ioConfig.esp32Variant ?? 'esp32-hybrid';
  const esp32Mac = ioConfig.esp32DeviceMac ?? 'A4:CF:12:9B:44:10';
  const contactorAmps = ioConfig.contactorRatingAmps ?? 25;

  const [issuingLicense, setIssuingLicense] = useState(false);
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [issuedExpiry, setIssuedExpiry] = useState<string | null>(null);
  const [licenseError, setLicenseError] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [publishingSched, setPublishingSched] = useState(false);
  const [schedNotice, setSchedNotice] = useState<string | null>(null);

  const availablePresets = platform === 'esp32' ? ESP32_DIN_PRESETS : IO_HAT_PRESETS;
  const availablePins = platform === 'esp32' ? ESP32_SAFE_GPIO_PINS : RASPBERRY_PI_SAFE_GPIO_PINS;
  const isCustomProfile =
    ioConfig.hatProfile === 'custom-gpio' || ioConfig.hatProfile === 'esp32-custom';

  const activePreset = useMemo(
    () => availablePresets.find((p) => p.id === ioConfig.hatProfile) ?? availablePresets[0],
    [availablePresets, ioConfig.hatProfile]
  );

  const runtimeChannelMap = useMemo(() => {
    const map = new Map<number, IoStatusResponse['channels'][number]>();
    for (const ch of ioStatus?.channels ?? []) {
      map.set(ch.channelNumber, ch);
    }
    return map;
  }, [ioStatus]);

  const energizedCount = useMemo(() => {
    let count = 0;
    for (const ch of ioConfig.channels) {
      if (runtimeChannelMap.get(ch.channelNumber)?.energized) count += 1;
    }
    return count;
  }, [ioConfig.channels, runtimeChannelMap]);

  const handlePlatformSwitch = (nextPlatform: ControllerPlatform) => {
    if (nextPlatform === platform) return;
    const defaultPreset =
      nextPlatform === 'esp32' ? ESP32_DIN_PRESETS[0] : IO_HAT_PRESETS[0];
    onUpdateIoConfig({
      ...ioConfig,
      controllerPlatform: nextPlatform,
      esp32Variant: ioConfig.esp32Variant ?? 'esp32-hybrid',
      esp32DeviceMac: ioConfig.esp32DeviceMac ?? 'A4:CF:12:9B:44:10',
      contactorRatingAmps: ioConfig.contactorRatingAmps ?? 25,
      hatProfile: defaultPreset.id,
      polarity: defaultPreset.defaultPolarity,
      channels: buildChannelsFromPreset(defaultPreset.id, ioConfig.channels),
    });
  };

  const handleHatChange = (hatProfile: IoHatProfileId) => {
    const preset = availablePresets.find((p) => p.id === hatProfile) ?? availablePresets[0];
    onUpdateIoConfig({
      ...ioConfig,
      hatProfile,
      polarity: preset.defaultPolarity,
      channels: buildChannelsFromPreset(hatProfile, ioConfig.channels),
    });
  };

  const handleChannelUpdate = (
    channelNumber: number,
    patch: Partial<RelayChannelConfig>
  ) => {
    onUpdateIoConfig({
      ...ioConfig,
      channels: ioConfig.channels.map((ch) =>
        ch.channelNumber === channelNumber ? { ...ch, ...patch } : ch
      ),
    });
  };

  const handleAddCustomChannel = () => {
    if (ioConfig.channels.length >= 8) return;
    const nextNum = ioConfig.channels.length + 1;
    const usedPins = new Set(ioConfig.channels.map((c) => c.gpioPin));
    const fallbackPin =
      availablePins.find((p) => !usedPins.has(p.bcm))?.bcm ?? availablePins[0].bcm;
    onUpdateIoConfig({
      ...ioConfig,
      hatProfile: platform === 'esp32' ? 'esp32-custom' : 'custom-gpio',
      channels: [
        ...ioConfig.channels,
        {
          channelNumber: nextNum,
          label: platform === 'esp32' ? `Contactor CH ${nextNum}` : `Relay CH ${nextNum}`,
          gpioPin: fallbackPin,
          contactType: 'NO',
          minHoldMinutes: 15,
          override: 'auto',
        },
      ],
    });
  };

  const handleRemoveLastCustomChannel = () => {
    if (ioConfig.channels.length <= 1) return;
    const removedChannel = ioConfig.channels[ioConfig.channels.length - 1];
    onAssignApplianceChannel(null, removedChannel.channelNumber);
    onUpdateIoConfig({
      ...ioConfig,
      hatProfile: platform === 'esp32' ? 'esp32-custom' : 'custom-gpio',
      channels: ioConfig.channels.slice(0, -1),
    });
  };

  const handleIssueHardwareLicense = async () => {
    setIssuingLicense(true);
    setLicenseError(null);
    try {
      const idToken = await onGetAuthToken();
      if (!idToken) {
        throw new Error('Sign in required to issue hardware license');
      }
      const res = await fetch('/api/license/issue', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          deviceMac: esp32Mac,
          variant: esp32Variant,
          planTier,
        }),
      });
      const json = (await res.json()) as {
        token?: string;
        expiresAt?: string;
        error?: string;
      };
      if (!res.ok || !json.token) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setIssuedToken(json.token);
      setIssuedExpiry(json.expiresAt ?? null);
    } catch (err) {
      setLicenseError(err instanceof Error ? err.message : 'Failed to issue license');
    } finally {
      setIssuingLicense(false);
    }
  };

  const handlePushSchedule = async () => {
    setPublishingSched(true);
    setSchedNotice(null);
    const result = await onPublishEsp32Schedule(esp32Mac);
    setSchedNotice(result.message);
    setPublishingSched(false);
  };

  const handleCopyToken = async () => {
    if (!issuedToken) return;
    try {
      await navigator.clipboard.writeText(issuedToken);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 2000);
    } catch {
      // Ignore clipboard rejection
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Hardware & Controller Overview Strip */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        {/* Controller Platform & Relay Board Preset */}
        <div className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Controller Hardware
            </span>
            <div
              role="group"
              aria-label="Controller platform"
              className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700"
            >
              {(
                [
                  { id: 'raspberry-pi', label: 'Pi 400' },
                  { id: 'esp32', label: 'ESP32 DIN' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handlePlatformSwitch(item.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    platform === item.id
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <select
            id="hat-profile-select"
            aria-label="Relay board profile"
            value={activePreset.id}
            onChange={(e) => handleHatChange(e.target.value as IoHatProfileId)}
            className="w-full px-3 py-2 text-sm font-medium bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-sky-500"
          >
            {availablePresets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
          </select>

          <p className="text-xs text-slate-500 dark:text-slate-400">{activePreset.description}</p>

          <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500 dark:text-slate-400">Logic:</span>
              <div
                role="group"
                aria-label="Relay logic polarity"
                className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700"
              >
                {(
                  [
                    { id: 'active-low', label: 'Active-LOW' },
                    { id: 'active-high', label: 'Active-HIGH' },
                  ] as const
                ).map((pol) => (
                  <button
                    key={pol.id}
                    type="button"
                    onClick={() =>
                      onUpdateIoConfig({ ...ioConfig, polarity: pol.id as RelayLogicPolarity })
                    }
                    className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      ioConfig.polarity === pol.id
                        ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {pol.label}
                  </button>
                ))}
              </div>
            </div>

            {platform === 'esp32' ? (
              <select
                aria-label="Consumer unit DIN contactor rating"
                value={contactorAmps}
                onChange={(e) =>
                  onUpdateIoConfig({ ...ioConfig, contactorRatingAmps: Number(e.target.value) })
                }
                className="px-2 py-1 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
              >
                <option value={5}>5A Pilot Relay</option>
                <option value={20}>20A DIN Contactor</option>
                <option value={25}>25A 3-Ph Contactor</option>
                <option value={40}>40A Boiler Contactor</option>
              </select>
            ) : null}
          </div>
        </div>

        {/* Driver / ESP32 Firmware Mode & Sync */}
        <div className="p-5 space-y-3">
          {platform === 'raspberry-pi' ? (
            <>
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>GPIO Hardware Driver</span>
                <span className="font-mono tabular-nums">{ioStatus?.hostArch ?? 'linux'}</span>
              </div>

              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {ioStatus?.hardwareAvailable
                    ? `Raspberry Pi GPIO (${ioStatus.driver})`
                    : 'Simulation Driver (Non-Pi Host)'}
                </span>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                {ioStatus?.hardwareAvailable
                  ? 'Physical GPIO chip detected. Relay outputs drive the Pi 40-pin header directly.'
                  : 'No /dev/gpiochip detected on this host. Relay states run in live simulation until deployed on your Pi 400.'}
              </p>

              <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ioConfig.autoDispatchEnabled}
                    onChange={(e) =>
                      onUpdateIoConfig({ ...ioConfig, autoDispatchEnabled: e.target.checked })
                    }
                    className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                  />
                  Auto-switch relays on schedule
                </label>

                <button
                  type="button"
                  onClick={onSyncNow}
                  disabled={syncingIo}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/50 border border-sky-200 dark:border-sky-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingIo ? 'animate-spin' : ''}`} />
                  Sync Outputs
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>ESP32 Firmware Variant</span>
                <span className="font-mono tabular-nums">{contactorAmps}A DIN Pilot</span>
              </div>

              <div
                role="group"
                aria-label="ESP32 firmware variant"
                className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700"
              >
                {(
                  [
                    { id: 'esp32-hybrid', label: 'Hybrid Wi-Fi Node' },
                    { id: 'esp32-standalone', label: 'Standalone Offline' },
                  ] as const
                ).map((variant) => (
                  <button
                    key={variant.id}
                    type="button"
                    onClick={() =>
                      onUpdateIoConfig({ ...ioConfig, esp32Variant: variant.id })
                    }
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      esp32Variant === variant.id
                        ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {variant.label}
                  </button>
                ))}
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                {esp32Variant === 'esp32-hybrid'
                  ? 'Polls Ed25519-signed schedules over HTTPS and caches 96-slot bitmasks in encrypted NVS.'
                  : 'Runs self-contained on ESP32 with embedded Web UI, NTP UK (London) clock, and on-chip scheduler.'}
              </p>

              <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {ioConfig.channels.length} contactor channels mapped
                </span>

                {esp32Variant === 'esp32-hybrid' ? (
                  <button
                    type="button"
                    onClick={handlePushSchedule}
                    disabled={publishingSched}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/50 border border-sky-200 dark:border-sky-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${publishingSched ? 'animate-spin' : ''}`} />
                    Push Signed Schedule
                  </button>
                ) : null}
              </div>
              {schedNotice ? (
                <div className="text-[11px] text-sky-700 dark:text-sky-300">{schedNotice}</div>
              ) : null}
            </>
          )}
        </div>

        {/* Circuit Output Summary & Safety Cutoff */}
        <div className="p-5 flex flex-col justify-between gap-4">
          <div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Active Energized Circuits
            </span>
            <div className="mt-1.5 text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {energizedCount} / {ioConfig.channels.length}
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Minimum hold guard prevents rapid relay or contactor chatter
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onAllOff}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-red-500"
            >
              <PowerOff className="w-3.5 h-3.5" />
              All Circuits OFF
            </button>

            {isCustomProfile ? (
              <>
                <button
                  type="button"
                  onClick={handleAddCustomChannel}
                  disabled={ioConfig.channels.length >= 8}
                  className="px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  + Channel
                </button>
                <button
                  type="button"
                  onClick={handleRemoveLastCustomChannel}
                  disabled={ioConfig.channels.length <= 1}
                  className="px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  - Channel
                </button>
              </>
            ) : null}
          </div>
        </div>
      </section>

      {/* Relay Channel & Appliance Circuit Matrix */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {platform === 'esp32'
                ? 'ESP32 DIN Contactor & Circuit Mapping'
                : 'Relay Channel & Appliance Circuit Mapping'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {platform === 'esp32'
                ? 'Assign safe ESP32 GPIOs (excludes SPI flash & boot strapping pins) to consumer unit contactors'
                : 'Bind each Pi IO HAT relay channel to a BCM GPIO pin and an appliance circuit'}
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Logic: {ioConfig.polarity === 'active-low' ? '0V = ON · 3.3V = OFF' : '3.3V = ON · 0V = OFF'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[920px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-5">Channel</th>
                <th className="py-3 px-3">Circuit Label</th>
                <th className="py-3 px-3">
                  {platform === 'esp32' ? 'ESP32 Safe GPIO' : 'Pi 40-Pin GPIO'}
                </th>
                <th className="py-3 px-3">Assigned Appliance</th>
                <th className="py-3 px-3">Contact / Dwell</th>
                <th className="py-3 px-3">Control Mode</th>
                <th className="py-3 px-3">Output State</th>
                <th className="py-3 px-5 text-right">Manual Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {ioConfig.channels.map((ch) => {
                const assignedAppliance = appliances.find(
                  (a) => a.relayChannel === ch.channelNumber
                );
                const plan = assignedAppliance
                  ? plans.find((p) => p.appliance.id === assignedAppliance.id)
                  : undefined;
                const runtime = runtimeChannelMap.get(ch.channelNumber);
                const isEnergized = runtime?.energized ?? false;
                const boardPin = getBoardPinForBcm(ch.gpioPin);

                return (
                  <tr
                    key={ch.channelNumber}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="py-3 px-5 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      CH {ch.channelNumber}
                    </td>

                    <td className="py-3 px-3">
                      <input
                        type="text"
                        value={ch.label}
                        aria-label={`Channel ${ch.channelNumber} label`}
                        onChange={(e) =>
                          handleChannelUpdate(ch.channelNumber, { label: e.target.value })
                        }
                        className="w-40 px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-sky-500"
                      />
                    </td>

                    <td className="py-3 px-3">
                      <select
                        aria-label={`Channel ${ch.channelNumber} GPIO pin`}
                        value={ch.gpioPin}
                        onChange={(e) =>
                          handleChannelUpdate(ch.channelNumber, {
                            gpioPin: Number(e.target.value),
                          })
                        }
                        className="px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                      >
                        {availablePins.map((pin) => (
                          <option key={pin.bcm} value={pin.bcm}>
                            GPIO {pin.bcm} ({pin.note})
                          </option>
                        ))}
                      </select>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 font-mono tabular-nums mt-0.5">
                        {platform === 'esp32' ? `Module Pin #${boardPin}` : `Header Pin #${boardPin}`}
                      </div>
                    </td>

                    <td className="py-3 px-3">
                      <select
                        aria-label={`Assigned appliance for channel ${ch.channelNumber}`}
                        value={assignedAppliance?.id ?? ''}
                        onChange={(e) =>
                          onAssignApplianceChannel(
                            e.target.value ? e.target.value : null,
                            ch.channelNumber
                          )
                        }
                        className="w-44 px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                      >
                        <option value="">Unassigned</option>
                        {appliances.map((app) => (
                          <option key={app.id} value={app.id}>
                            {app.name} ({app.powerKw.toFixed(1)} kW)
                          </option>
                        ))}
                      </select>
                      {plan ? (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                          {plan.status === 'run-now' ? 'In optimal window' : plan.startsInLabel}
                        </div>
                      ) : null}
                    </td>

                    <td className="py-3 px-3">
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label={`Channel ${ch.channelNumber} contact type`}
                          value={ch.contactType}
                          onChange={(e) =>
                            handleChannelUpdate(ch.channelNumber, {
                              contactType: e.target.value as RelayContactType,
                            })
                          }
                          className="px-2 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                        >
                          <option value="NO">NO</option>
                          <option value="NC">NC</option>
                        </select>
                        <select
                          aria-label={`Channel ${ch.channelNumber} minimum dwell time`}
                          value={ch.minHoldMinutes}
                          onChange={(e) =>
                            handleChannelUpdate(ch.channelNumber, {
                              minHoldMinutes: Number(e.target.value),
                            })
                          }
                          className="px-2 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                        >
                          <option value={0}>0m</option>
                          <option value={5}>5m</option>
                          <option value={15}>15m</option>
                          <option value={30}>30m</option>
                          <option value={60}>60m</option>
                        </select>
                      </div>
                    </td>

                    <td className="py-3 px-3">
                      <div
                        role="group"
                        aria-label={`Channel ${ch.channelNumber} override mode`}
                        className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700"
                      >
                        {(
                          [
                            { id: 'auto', label: 'Auto' },
                            { id: 'force-on', label: 'ON' },
                            { id: 'force-off', label: 'OFF' },
                          ] as const
                        ).map((mode) => (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() =>
                              handleChannelUpdate(ch.channelNumber, {
                                override: mode.id as RelayOverrideMode,
                              })
                            }
                            className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                              ch.override === mode.id
                                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                            }`}
                          >
                            {mode.label}
                          </button>
                        ))}
                      </div>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <div
                        className={`font-mono tabular-nums font-semibold ${
                          isEnergized
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {isEnergized ? 'ENERGIZED (ON)' : 'OPEN (OFF)'}
                      </div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                        Pin level: {runtime ? (runtime.gpioLevel === 1 ? 'HIGH (3.3V)' : 'LOW (0V)') : 'Idle'}
                      </div>
                    </td>

                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onManualChannelToggle(ch, !isEnergized)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                          isEnergized
                            ? 'border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-900/40'
                            : 'border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-900/40'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        {isEnergized ? 'Turn OFF' : 'Pulse ON'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* ESP32 Anti-Cloning License Provisioning & Firmware Variants */}
      {platform === 'esp32' ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                ESP32 Anti-Cloning Hardware License & Firmware Variants
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Bind Ed25519 licenses to each ESP32 chip’s read-only factory eFuse MAC and download hardened firmware
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href="/downloads/esp32-hybrid.tar.gz"
                download="virtapi-esp32-hybrid-1.0.0.tar.gz"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Hybrid Firmware (.tar.gz)
              </a>
              <a
                href="/downloads/esp32-standalone.tar.gz"
                download="virtapi-esp32-standalone-1.0.0.tar.gz"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Standalone Firmware (.tar.gz)
              </a>
              <a
                href="/downloads/esp32-esphome.yaml"
                download="virtapi-din-contactor.yaml"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                ESPHome DIN YAML
              </a>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-6 space-y-3">
              <label
                htmlFor="esp32-efuse-mac"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Target ESP32 Factory eFuse MAC Address
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="esp32-efuse-mac"
                  type="text"
                  value={esp32Mac}
                  onChange={(e) =>
                    onUpdateIoConfig({ ...ioConfig, esp32DeviceMac: e.target.value })
                  }
                  placeholder="A4:CF:12:9B:44:10"
                  className="flex-1 min-w-44 px-3 py-2 text-xs font-mono uppercase bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  disabled={issuingLicense}
                  onClick={handleIssueHardwareLicense}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {issuingLicense ? 'Signing…' : `Issue ${esp32Variant} License`}
                </button>
              </div>

              {licenseError ? (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                  {licenseError}
                </div>
              ) : null}

              {issuedToken ? (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      Signed Ed25519 Hardware Token (valid until{' '}
                      {issuedExpiry ? new Date(issuedExpiry).toLocaleDateString('en-GB') : '—'})
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyToken}
                      className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline"
                    >
                      {copiedToken ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedToken ? 'Copied' : 'Copy Token'}
                    </button>
                  </div>
                  <pre className="p-3 rounded-lg bg-slate-950 text-emerald-300 text-[11px] font-mono overflow-x-auto break-all whitespace-pre-wrap">
                    {issuedToken}
                  </pre>
                </div>
              ) : null}
            </div>

            <div className="lg:col-span-6 space-y-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              <div className="font-semibold text-slate-900 dark:text-slate-200">
                Reverse-Engineering & Counterfeit Protections Included:
              </div>
              <ul className="list-disc pl-4 space-y-1.5">
                <li>
                  <strong className="text-slate-900 dark:text-slate-200">Asymmetric Ed25519 + eFuse MAC:</strong>{' '}
                  Each download injects the server’s 32-byte public key into{' '}
                  <code className="font-mono">common/license_pubkey.h</code>; the private key never
                  leaves the server, and cloned chips with different silicon MACs are locked OFF.
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-slate-200">AES-256 Flash Encryption & Secure Boot V2:</strong>{' '}
                  Included <code className="font-mono">sdkconfig.release.defaults</code> encrypts
                  firmware & NVS keys in hardware and disables JTAG/UART flash readout on retail units.
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-slate-200">Signed Hybrid Schedules:</strong>{' '}
                  Hybrid nodes verify server Ed25519 signatures over every 96-slot switching timetable
                  so spoofed Wi-Fi packets cannot energize contactors.
                </li>
              </ul>
            </div>
          </div>
        </section>
      ) : null}

      {/* Bottom Split: Switching Log + Hardware Safety Notes */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Recent Relay Switching Events
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {(ioStatus?.events ?? []).length} recorded
            </span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-72 overflow-y-auto">
            {(ioStatus?.events ?? []).length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No relay transitions yet. Toggle a channel or click Sync Outputs to test switching.
              </div>
            ) : (
              (ioStatus?.events ?? []).map((ev) => (
                <div
                  key={ev.id}
                  className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {formatUkClock(new Date(ev.timestamp).getTime())}
                    </span>
                    <span
                      className={`font-mono font-semibold ${
                        ev.state === 'ON'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      CH{ev.channelNumber} → {ev.state}
                    </span>
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {ev.applianceName}
                    </span>
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    GPIO {ev.gpioPin} · {ev.reason}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <h2 className="text-sm font-semibold">
              {platform === 'esp32'
                ? 'Consumer Unit DIN Contactor Safety (UK)'
                : 'Pi 400 & UK Circuit Safety'}
            </h2>
          </div>
          {platform === 'esp32' ? (
            <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed list-disc pl-4">
              <li>
                <strong className="text-slate-900 dark:text-slate-200">Pilot Relays Only:</strong>{' '}
                Never switch 13A–16A immersion boilers or 32A EV chargers through bare PCB relays.
                Use opto-isolated ESP32 outputs to switch 20A–40A{' '}
                <strong>DIN-rail modular contactors</strong> (ABB/Hager/Finder) with RC snubbers.
              </li>
              <li>
                <strong className="text-slate-900 dark:text-slate-200">BS 7671 MCB & RCBO:</strong>{' '}
                Keep each controlled load protected by its dedicated MCB/RCBO (30 mA RCD under 18th
                Edition IET Wiring Regulations), with fixed consumer unit work signed off under
                Part P by a NICEIC/NAPIT registered electrician.
              </li>
              <li>
                <strong className="text-slate-900 dark:text-slate-200">Failsafe Default:</strong>{' '}
                All ESP32 outputs initialize OPEN (OFF) on boot, brownout, or license lock.
              </li>
            </ul>
          ) : (
            <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed list-disc pl-4">
              <li>
                <strong className="text-slate-900 dark:text-slate-200">40-Pin Header Connection:</strong>{' '}
                Use a 40-pin female-to-male IDC ribbon cable or GPIO edge adapter on the rear of the
                Raspberry Pi 400 to mount your relay HAT flat on the desk.
              </li>
              <li>
                <strong className="text-slate-900 dark:text-slate-200">DIN Contactor Pilot Only:</strong>{' '}
                Standard Pi relay HATs are rated for 5A–10A resistive loads. For 7.4 kW EV chargers,
                3 kW immersion heaters, or storage heaters, switch a 230V DIN-rail contactor coil
                installed by a Part P qualified UK electrician.
              </li>
              <li>
                <strong className="text-slate-900 dark:text-slate-200">Immersion & Thermal Cutout:</strong>{' '}
                Ensure hot water immersion cylinders retain their mechanical dual-thermostat thermal
                cutout upstream of smart switching.
              </li>
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
