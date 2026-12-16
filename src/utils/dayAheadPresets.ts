import type { RawPriceSlot } from '../types';
import { formatUkDate } from './pricing';

export type DayAheadPresetId = 'winter-weekday' | 'windy-night' | 'cold-peak';

export interface DayAheadPreset {
  id: DayAheadPresetId;
  name: string;
  summary: string;
  // 24 hourly spot prices in p/kWh (excl. VAT) from 00:00 to 23:00 UK local time
  hourlySpotsExclVat: number[];
}

export const DAY_AHEAD_PRESETS: DayAheadPreset[] = [
  {
    id: 'winter-weekday',
    name: 'Winter Weekday (UK)',
    summary: 'Low overnight 4.5–6.5p, daytime 11–14p, evening peak 19–24p',
    hourlySpotsExclVat: [
      5.8, 5.1, 4.6, 4.5, 4.9, 6.4, 10.2, 14.8, 17.4, 15.6, 13.2, 11.9,
      11.2, 11.6, 12.8, 15.4, 19.6, 23.8, 22.1, 18.4, 14.2, 10.6, 8.1, 6.5,
    ],
  },
  {
    id: 'windy-night',
    name: 'Windy / Negative Night',
    summary: 'High UK wind overnight (-0.8 to 2.2p), mild daytime 7–11p',
    hourlySpotsExclVat: [
      0.8, -0.4, -0.8, -0.5, 0.2, 1.4, 3.6, 6.2, 7.8, 7.1, 6.4, 5.9,
      6.1, 6.8, 7.9, 9.2, 10.8, 11.5, 9.8, 7.4, 4.9, 2.8, 1.7, 1.1,
    ],
  },
  {
    id: 'cold-peak',
    name: 'Calm Cold Peak',
    summary: 'High winter demand 10–35p with steep 16:00–19:00 peak',
    hourlySpotsExclVat: [
      10.8, 10.1, 9.6, 9.8, 11.2, 14.5, 20.4, 27.6, 30.8, 26.2, 22.4, 20.5,
      19.8, 20.4, 23.1, 27.8, 33.6, 35.2, 31.4, 25.8, 19.6, 15.4, 12.8, 11.4,
    ],
  },
];

function getUkParts(epochMs: number): {
  dateStr: string;
  hour: number;
  minute: number;
} {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(epochMs));

  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  return {
    dateStr: `${map.year}-${map.month}-${map.day}`,
    hour: Number(map.hour) % 24,
    minute: Number(map.minute),
  };
}

export function getUkMidnightUtcMs(targetDateStr: string): number {
  const [year, month, day] = targetDateStr.split('-').map(Number);
  // UK is UTC+0 (GMT) or UTC+1 (BST), so start search 2 hours before UTC midnight
  const baseUtc = Date.UTC(year, month - 1, day, 0, 0, 0) - 2 * 3600000;
  for (let offsetHours = 0; offsetHours <= 4; offsetHours += 1) {
    const candidate = baseUtc + offsetHours * 3600000;
    const parts = getUkParts(candidate);
    if (parts.dateStr === targetDateStr && parts.hour === 0 && parts.minute === 0) {
      return candidate;
    }
  }
  return Date.UTC(year, month - 1, day, 0, 0, 0);
}

export function buildDaySlotsFromHourlyArray(
  dateStr: string,
  hourlySpotsExclVat: number[]
): RawPriceSlot[] {
  const dayStartMs = getUkMidnightUtcMs(dateStr);
  const nextDayDateStr = formatUkDate(dayStartMs + 28 * 3600000);
  const nextDayStartMs = getUkMidnightUtcMs(nextDayDateStr);
  const hoursInDay = Math.round((nextDayStartMs - dayStartMs) / 3600000);

  const slots: RawPriceSlot[] = [];
  for (let h = 0; h < hoursInDay; h += 1) {
    const spot = hourlySpotsExclVat[Math.min(h, hourlySpotsExclVat.length - 1)] ?? 8.0;
    const startMs = dayStartMs + h * 3600000;
    const endMs = startMs + 3600000;
    slots.push({
      start: new Date(startMs).toISOString(),
      end: new Date(endMs).toISOString(),
      spotCentsPerKwh: Number(spot.toFixed(3)),
      eurPerMwh: Number((spot * 10).toFixed(2)),
    });
  }
  return slots;
}

export function generateLocalDayAheadSlots(
  presetId: DayAheadPresetId,
  nowMs: number
): RawPriceSlot[] {
  const preset =
    DAY_AHEAD_PRESETS.find((p) => p.id === presetId) ?? DAY_AHEAD_PRESETS[0];
  const todayStr = formatUkDate(nowMs);
  const tomorrowStr = formatUkDate(nowMs + 24 * 3600000);

  const todaySlots = buildDaySlotsFromHourlyArray(todayStr, preset.hourlySpotsExclVat);
  // Shift tomorrow slightly (+/- 8%) so tomorrow looks distinct from today
  const tomorrowHourly = preset.hourlySpotsExclVat.map((val, idx) =>
    Number((val * (idx % 2 === 0 ? 0.94 : 1.04)).toFixed(2))
  );
  const tomorrowSlots = buildDaySlotsFromHourlyArray(tomorrowStr, tomorrowHourly);

  return [...todaySlots, ...tomorrowSlots];
}

export function extractHourlyForDate(
  slots: RawPriceSlot[],
  targetDateStr: string,
  fallback: number[] = DAY_AHEAD_PRESETS[0].hourlySpotsExclVat
): number[] {
  const hourly = [...fallback];
  const buckets = new Map<number, number[]>();

  for (const slot of slots) {
    const startMs = new Date(slot.start).getTime();
    const parts = getUkParts(startMs);
    if (parts.dateStr !== targetDateStr) continue;
    const list = buckets.get(parts.hour) ?? [];
    list.push(slot.spotCentsPerKwh);
    buckets.set(parts.hour, list);
  }

  for (let h = 0; h < 24; h += 1) {
    const vals = buckets.get(h);
    if (vals && vals.length > 0) {
      const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
      hourly[h] = Number(avg.toFixed(2));
    }
  }

  return hourly;
}

export function replaceDaySlots(
  existingSlots: RawPriceSlot[],
  targetDateStr: string,
  hourlySpotsExclVat: number[]
): RawPriceSlot[] {
  const kept = existingSlots.filter((s) => {
    const d = formatUkDate(new Date(s.start).getTime());
    return d !== targetDateStr;
  });
  const replaced = buildDaySlotsFromHourlyArray(targetDateStr, hourlySpotsExclVat);
  return [...kept, ...replaced].sort(
    (a, b) => new Date(a.start).getTime() - new Date(b.start).getTime()
  );
}

/**
 * Parses pasted text (comma/semicolon/newline separated numbers, Finnish decimal commas,
 * CSV rows like "00:00,4.12", or JSON arrays) into up to 24 hourly spot numbers.
 */
export function parseDayAheadImport(rawText: string): number[] | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // 1. Try JSON array first
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const arr = Array.isArray(parsed)
        ? parsed
        : typeof parsed === 'object' &&
            parsed !== null &&
            Array.isArray((parsed as { prices?: unknown[] }).prices)
          ? (parsed as { prices: unknown[] }).prices
          : null;

      if (arr && arr.length > 0) {
        const nums: number[] = [];
        for (const item of arr) {
          if (typeof item === 'number' && Number.isFinite(item)) {
            nums.push(item);
          } else if (typeof item === 'object' && item !== null) {
            const obj = item as Record<string, unknown>;
            const candidate =
              obj.spotCentsPerKwh ?? obj.price ?? obj.PriceNoTax ?? obj.spot ?? obj.value;
            if (typeof candidate === 'number' && Number.isFinite(candidate)) {
              nums.push(candidate);
            }
          }
        }
        if (nums.length >= 1) {
          return padOrSlice24(nums);
        }
      }
    } catch {
      // Fall through to text/CSV parsing
    }
  }

  // 2. Line-by-line or token-by-token parsing
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const extracted: number[] = [];

  if (lines.length >= 12) {
    for (const line of lines) {
      // Skip header lines with no digits
      if (!/\d/.test(line)) continue;
      // Split by semicolon, tab, or comma (handle Finnish "4,52" if semicolon/tab delimited)
      const cols = line.includes(';') || line.includes('\t')
        ? line.split(/[;\t]+/)
        : line.split(',');

      // Pick the last numeric column on the line (handles "00:00, 4.25" or "2026-12-15 00:00; 4,25")
      for (let i = cols.length - 1; i >= 0; i -= 1) {
        const cleaned = cols[i].trim().replace(',', '.').replace(/[^0-9.-]/g, '');
        if (!cleaned || cleaned === '-' || cleaned === '.') continue;
        const val = Number(cleaned);
        if (Number.isFinite(val)) {
          extracted.push(val);
          break;
        }
      }
    }
  } else {
    // Single-line list like "4.1, 3.6, 3.2, ..."
    const tokens = trimmed.split(/[\s,;]+/).filter(Boolean);
    for (const tok of tokens) {
      const cleaned = tok.replace(',', '.');
      const val = Number(cleaned);
      if (Number.isFinite(val)) {
        extracted.push(val);
      }
    }
  }

  if (extracted.length < 1) return null;
  return padOrSlice24(extracted);
}

function padOrSlice24(nums: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < 24; i += 1) {
    const val = nums[i] ?? nums[nums.length - 1] ?? 5.0;
    out.push(Number(val.toFixed(2)));
  }
  return out;
}
