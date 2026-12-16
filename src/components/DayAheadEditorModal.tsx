import { Download, Upload, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { RawPriceSlot } from '../types';
import {
  DAY_AHEAD_PRESETS,
  extractHourlyForDate,
  parseDayAheadImport,
  replaceDaySlots,
} from '../utils/dayAheadPresets';
import { formatUkDate } from '../utils/pricing';

interface DayAheadEditorModalProps {
  slots: RawPriceSlot[];
  nowMs: number;
  onSaveSlots: (nextSlots: RawPriceSlot[], sourceLabel: string) => void;
  onOptionalWebFetch: () => Promise<void>;
  onClose: () => void;
}

export function DayAheadEditorModal({
  slots,
  nowMs,
  onSaveSlots,
  onOptionalWebFetch,
  onClose,
}: DayAheadEditorModalProps) {
  const todayStr = formatUkDate(nowMs);
  const tomorrowStr = formatUkDate(nowMs + 24 * 3600000);

  const [selectedDay, setSelectedDay] = useState<'today' | 'tomorrow'>('today');
  const [todayHours, setTodayHours] = useState<number[]>(() =>
    extractHourlyForDate(slots, todayStr)
  );
  const [tomorrowHours, setTomorrowHours] = useState<number[]>(() =>
    extractHourlyForDate(slots, tomorrowStr)
  );
  const [pasteText, setPasteText] = useState('');
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [fetchingWeb, setFetchingWeb] = useState(false);

  const activeHours = selectedDay === 'today' ? todayHours : tomorrowHours;
  const setActiveHours = selectedDay === 'today' ? setTodayHours : setTomorrowHours;

  const stats = useMemo(() => {
    const min = Math.min(...activeHours);
    const max = Math.max(...activeHours);
    const avg = activeHours.reduce((a, b) => a + b, 0) / activeHours.length;
    return { min, max, avg };
  }, [activeHours]);

  const handleHourChange = (hourIdx: number, rawVal: string) => {
    const parsed = Number(rawVal.replace(',', '.'));
    setActiveHours((prev) =>
      prev.map((v, idx) => (idx === hourIdx ? (Number.isFinite(parsed) ? parsed : 0) : v))
    );
  };

  const handleApplyPaste = () => {
    const parsed = parseDayAheadImport(pasteText);
    if (!parsed) {
      setImportFeedback('Could not find numeric hourly prices. Paste 24 numbers or CSV rows.');
      return;
    }
    setActiveHours(parsed);
    setImportFeedback(
      `Applied 24 hourly spot values to ${selectedDay === 'today' ? 'Today' : 'Tomorrow'}.`
    );
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setPasteText(text);
      const parsed = parseDayAheadImport(text);
      if (parsed) {
        setActiveHours(parsed);
        setImportFeedback(
          `Loaded ${file.name} into ${selectedDay === 'today' ? 'Today' : 'Tomorrow'} (24 hours).`
        );
      } else {
        setImportFeedback(`Could not parse hourly prices from ${file.name}.`);
      }
    } catch {
      setImportFeedback('Unable to read selected file.');
    }
    e.target.value = '';
  };

  const handleOptionalPull = async () => {
    setFetchingWeb(true);
    setImportFeedback(null);
    try {
      await onOptionalWebFetch();
      onClose();
    } catch {
      setImportFeedback('Public web feed unreachable. Edit or paste day-ahead prices locally.');
    } finally {
      setFetchingWeb(false);
    }
  };

  const handleSave = () => {
    let updated = replaceDaySlots(slots, todayStr, todayHours);
    updated = replaceDaySlots(updated, tomorrowStr, tomorrowHours);
    onSaveSlots(updated, 'Local Day-Ahead Schedule (Offline)');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dayahead-modal-title"
    >
      <div className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl my-8">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2
              id="dayahead-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Day-Ahead Prices (Offline / Local Input)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Enter, paste, or import 24 hourly spot prices (p/kWh excl. VAT) — no API access required
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close day-ahead editor"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[78vh] overflow-y-auto">
          {/* Day Toggle + Presets */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Select day to edit"
              className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700"
            >
              <button
                type="button"
                onClick={() => setSelectedDay('today')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedDay === 'today'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Today ({todayStr})
              </button>
              <button
                type="button"
                onClick={() => setSelectedDay('tomorrow')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedDay === 'tomorrow'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Tomorrow ({tomorrowStr})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500 dark:text-slate-400">Load Preset:</span>
              {DAY_AHEAD_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setActiveHours([...preset.hourlySpotsExclVat]);
                    setImportFeedback(`Loaded "${preset.name}" into ${selectedDay}.`);
                  }}
                  className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  {preset.name}
                </button>
              ))}
            </div>
          </div>

          {/* 24-Hour Spot Price Grid */}
          <div>
            <div className="flex items-center justify-between mb-2 text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Hourly Spot Excl. VAT (p/kWh · UK)
              </span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Min {stats.min.toFixed(1)}p · Avg {stats.avg.toFixed(1)}p · Max{' '}
                {stats.max.toFixed(1)}p
              </span>
            </div>

            <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2">
              {activeHours.map((val, hour) => (
                <div key={hour} className="flex flex-col">
                  <label
                    htmlFor={`hour-input-${hour}`}
                    className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mb-1"
                  >
                    {String(hour).padStart(2, '0')}:00
                  </label>
                  <input
                    id={`hour-input-${hour}`}
                    type="number"
                    step="0.1"
                    value={val}
                    onChange={(e) => handleHourChange(hour, e.target.value)}
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-sky-500"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Paste / CSV / JSON Import Box */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="dayahead-paste"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Paste 24 Hourly Values or Import CSV / JSON
              </label>

              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer transition-colors">
                <Upload className="w-3.5 h-3.5" />
                Upload CSV / JSON
                <input
                  type="file"
                  accept=".csv,.txt,.json"
                  onChange={handleFileUpload}
                  className="sr-only"
                />
              </label>
            </div>

            <textarea
              id="dayahead-paste"
              rows={2}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="Paste comma/newline numbers (e.g. 4.1, 3.6, 3.2...) or CSV rows (00:00, 4.10)"
              className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-sky-500"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleApplyPaste}
                  disabled={!pasteText.trim()}
                  className="px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Apply Pasted Prices
                </button>

                <button
                  type="button"
                  onClick={handleOptionalPull}
                  disabled={fetchingWeb}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  {fetchingWeb ? 'Pulling…' : 'Optional: Pull Public Feed'}
                </button>
              </div>

              {importFeedback ? (
                <span className="text-xs text-sky-700 dark:text-sky-400">{importFeedback}</span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Save Day-Ahead Schedule
          </button>
        </div>
      </div>
    </div>
  );
}
