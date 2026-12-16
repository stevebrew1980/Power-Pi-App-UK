import { X } from 'lucide-react';
import { useState } from 'react';
import type { Appliance, ApplianceCategory, RelayChannelConfig, ScheduleMode } from '../types';

interface ApplianceModalProps {
  initial?: Appliance | null;
  relayChannels: RelayChannelConfig[];
  onSave: (appliance: Appliance) => void;
  onClose: () => void;
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);

export function ApplianceModal({ initial, relayChannels, onSave, onClose }: ApplianceModalProps) {
  const [name, setName] = useState(initial?.name ?? '');
  const [category, setCategory] = useState<ApplianceCategory>(initial?.category ?? 'custom');
  const [powerKw, setPowerKw] = useState(String(initial?.powerKw ?? 2.0));
  const [durationMinutes, setDurationMinutes] = useState(String(initial?.durationMinutes ?? 120));
  const [mode, setMode] = useState<ScheduleMode>(initial?.mode ?? 'contiguous');
  const [anytime, setAnytime] = useState(
    initial ? initial.earliestHour === 0 && initial.latestFinishHour === 0 : true
  );
  const [earliestHour, setEarliestHour] = useState(
    initial && !(initial.earliestHour === 0 && initial.latestFinishHour === 0)
      ? initial.earliestHour
      : 18
  );
  const [latestFinishHour, setLatestFinishHour] = useState(
    initial && !(initial.earliestHour === 0 && initial.latestFinishHour === 0)
      ? initial.latestFinishHour
      : 7
  );
  const [maxPriceInput, setMaxPriceInput] = useState(
    initial?.maxPriceCents !== null && initial?.maxPriceCents !== undefined
      ? String(initial.maxPriceCents)
      : ''
  );
  const [relayChannel, setRelayChannel] = useState<string>(
    initial?.relayChannel !== null && initial?.relayChannel !== undefined
      ? String(initial.relayChannel)
      : ''
  );
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Enter an appliance name.');
      return;
    }
    const parsedPower = Number(powerKw);
    if (!Number.isFinite(parsedPower) || parsedPower <= 0 || parsedPower > 50) {
      setError('Power draw must be between 0.1 and 50 kW.');
      return;
    }
    const parsedDuration = Number(durationMinutes);
    if (!Number.isFinite(parsedDuration) || parsedDuration < 15 || parsedDuration > 1440) {
      setError('Duration must be between 15 and 1440 minutes.');
      return;
    }
    const parsedMaxPrice = maxPriceInput.trim() === '' ? null : Number(maxPriceInput);
    if (parsedMaxPrice !== null && !Number.isFinite(parsedMaxPrice)) {
      setError('Price ceiling must be a valid number.');
      return;
    }

    onSave({
      id: initial?.id ?? `appliance-${Date.now()}`,
      name: trimmedName,
      category,
      powerKw: Number(parsedPower.toFixed(2)),
      durationMinutes: Math.round(parsedDuration / 15) * 15,
      mode,
      earliestHour: anytime ? 0 : earliestHour,
      latestFinishHour: anytime ? 0 : latestFinishHour,
      maxPriceCents: parsedMaxPrice,
      relayChannel: relayChannel ? Number(relayChannel) : null,
      enabled: initial?.enabled ?? true,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="appliance-modal-title"
    >
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2
            id="appliance-modal-title"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            {initial ? 'Edit Appliance' : 'Add Appliance'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error ? (
            <p className="text-xs font-medium text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2">
              {error}
            </p>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label
                htmlFor="app-name"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Appliance Name
              </label>
              <input
                id="app-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Immersion Heater, EV Charger, Dryer"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-sky-500"
              />
            </div>

            <div>
              <label
                htmlFor="app-category"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Category
              </label>
              <select
                id="app-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ApplianceCategory)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-sky-500"
              >
                <option value="ev">EV Charging</option>
                <option value="heating">Heating / Immersion / Heat Pump</option>
                <option value="kitchen">Kitchen</option>
                <option value="laundry">Laundry</option>
                <option value="custom">Other Load</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="app-power"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Power Draw (kW)
              </label>
              <input
                id="app-power"
                type="number"
                step="0.1"
                min="0.1"
                max="50"
                value={powerKw}
                onChange={(e) => setPowerKw(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-sky-500"
              />
            </div>

            <div>
              <label
                htmlFor="app-duration"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Run Duration (minutes)
              </label>
              <select
                id="app-duration"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-sky-500"
              >
                {[30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480].map((mins) => (
                  <option key={mins} value={mins}>
                    {mins} min ({(mins / 60).toFixed(2).replace(/\.00$/, '')}h)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="app-cap"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Max Price Cap (p/kWh, optional)
              </label>
              <input
                id="app-cap"
                type="number"
                step="0.5"
                value={maxPriceInput}
                onChange={(e) => setMaxPriceInput(e.target.value)}
                placeholder="No cap"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-sky-500"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="app-relay"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Pi IO HAT Relay Circuit
              </label>
              <select
                id="app-relay"
                value={relayChannel}
                onChange={(e) => setRelayChannel(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-sky-500"
              >
                <option value="">Advisory only (no relay output)</option>
                {relayChannels.map((ch) => (
                  <option key={ch.channelNumber} value={ch.channelNumber}>
                    CH {ch.channelNumber} · {ch.label} (GPIO {ch.gpioPin})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Scheduling Strategy
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode('contiguous')}
                className={`px-3 py-2 text-left rounded-lg border text-xs transition-colors ${
                  mode === 'contiguous'
                    ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-300 dark:border-sky-700 text-sky-900 dark:text-sky-100'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <div className="font-semibold">Contiguous Block</div>
                <div className="text-[11px] opacity-80 mt-0.5">
                  Uninterrupted run (washer, dishwasher)
                </div>
              </button>
              <button
                type="button"
                onClick={() => setMode('flexible')}
                className={`px-3 py-2 text-left rounded-lg border text-xs transition-colors ${
                  mode === 'flexible'
                    ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-300 dark:border-sky-700 text-sky-900 dark:text-sky-100'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <div className="font-semibold">Cheapest Slots</div>
                <div className="text-[11px] opacity-80 mt-0.5">
                  Picks lowest slots (EV, boiler, heating)
                </div>
              </button>
            </div>
          </div>

          <div className="pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={anytime}
                onChange={(e) => setAnytime(e.target.checked)}
                className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
              />
              Allow scheduling any hour of the day (24/7)
            </label>

            {!anytime ? (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="earliest-hour"
                    className="block text-xs text-slate-500 dark:text-slate-400 mb-1"
                  >
                    Earliest Start (UK Time)
                  </label>
                  <select
                    id="earliest-hour"
                    value={earliestHour}
                    onChange={(e) => setEarliestHour(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    {HOURS.map((h) => (
                      <option key={h} value={h}>
                        {String(h).padStart(2, '0')}:00
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="latest-hour"
                    className="block text-xs text-slate-500 dark:text-slate-400 mb-1"
                  >
                    Must Finish By (UK Time)
                  </label>
                  <select
                    id="latest-hour"
                    value={latestFinishHour}
                    onChange={(e) => setLatestFinishHour(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    {HOURS.map((h) => (
                      <option key={h} value={h}>
                        {String(h).padStart(2, '0')}:00
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {initial ? 'Save Changes' : 'Add Appliance'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
