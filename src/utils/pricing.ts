import type {
  Appliance,
  AppliancePlan,
  PricedSlot,
  PriceResolution,
  PriceTier,
  RawPriceSlot,
  ScheduledSlotRef,
  TariffSettings,
} from '../types';

const ukDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/London',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const ukTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const ukClockFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const ukDayLabelFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

export function formatUkDate(epochMs: number): string {
  return ukDateFormatter.format(new Date(epochMs));
}

export function formatUkTime(epochMs: number): string {
  return ukTimeFormatter.format(new Date(epochMs));
}

export function formatUkClock(epochMs: number): string {
  return ukClockFormatter.format(new Date(epochMs));
}

export function formatUkDayLabel(epochMs: number): string {
  return ukDayLabelFormatter.format(new Date(epochMs));
}

export const formatHelsinkiDate = formatUkDate;
export const formatHelsinkiTime = formatUkTime;
export const formatHelsinkiClock = formatUkClock;
export const formatHelsinkiDayLabel = formatUkDayLabel;

function getHelsinkiHourMinute(epochMs: number): { hour: number; minute: number; dateStr: string } {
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
  const hour = Number(map.hour) % 24;
  const minute = Number(map.minute);
  return {
    hour,
    minute,
    dateStr: `${map.year}-${map.month}-${map.day}`,
  };
}

function getTier(spotDisplayCents: number, tariff: TariffSettings): PriceTier {
  if (spotDisplayCents <= tariff.lowThresholdCents) return 'low';
  if (spotDisplayCents >= tariff.peakThresholdCents) return 'peak';
  return 'moderate';
}

export function buildPricedSlots(
  rawSlots: RawPriceSlot[],
  resolution: PriceResolution,
  tariff: TariffSettings,
  nowMs: number
): PricedSlot[] {
  if (rawSlots.length === 0) return [];

  const todayStr = formatHelsinkiDate(nowMs);
  const tomorrowStr = formatHelsinkiDate(nowMs + 24 * 60 * 60 * 1000);

  const normalizedRaw = rawSlots.map((slot) => {
    const startMs = new Date(slot.start).getTime();
    const endMs = new Date(slot.end).getTime();
    return {
      ...slot,
      startMs,
      endMs,
    };
  });

  let grouped: Array<{
    startMs: number;
    endMs: number;
    spotCentsPerKwh: number;
    eurPerMwh: number;
  }> = [];

  if (resolution === '15') {
    grouped = normalizedRaw.map((s) => ({
      startMs: s.startMs,
      endMs: s.endMs,
      spotCentsPerKwh: s.spotCentsPerKwh,
      eurPerMwh: s.eurPerMwh,
    }));
  } else {
    const hourBuckets = new Map<
      string,
      {
        minStartMs: number;
        maxEndMs: number;
        spotSum: number;
        mwhSum: number;
        count: number;
      }
    >();

    for (const s of normalizedRaw) {
      const { dateStr, hour } = getHelsinkiHourMinute(s.startMs);
      const key = `${dateStr}-${String(hour).padStart(2, '0')}`;
      const existing = hourBuckets.get(key);
      if (!existing) {
        hourBuckets.set(key, {
          minStartMs: s.startMs,
          maxEndMs: s.endMs,
          spotSum: s.spotCentsPerKwh,
          mwhSum: s.eurPerMwh,
          count: 1,
        });
      } else {
        existing.minStartMs = Math.min(existing.minStartMs, s.startMs);
        existing.maxEndMs = Math.max(existing.maxEndMs, s.endMs);
        existing.spotSum += s.spotCentsPerKwh;
        existing.mwhSum += s.eurPerMwh;
        existing.count += 1;
      }
    }

    grouped = Array.from(hourBuckets.values())
      .sort((a, b) => a.minStartMs - b.minStartMs)
      .map((b) => ({
        startMs: b.minStartMs,
        endMs: b.maxEndMs,
        spotCentsPerKwh: Number((b.spotSum / b.count).toFixed(3)),
        eurPerMwh: Number((b.mwhSum / b.count).toFixed(2)),
      }));
  }

  return grouped.map((g) => {
    const durationHours = Math.max(0.25, (g.endMs - g.startMs) / 3600000);
    const spotWithVatCents = g.spotCentsPerKwh * (1 + tariff.vatPercent / 100);
    const spotBase = tariff.includeVat ? spotWithVatCents : g.spotCentsPerKwh;
    const allInCents =
      spotBase +
      tariff.retailerMarginCents +
      (tariff.includeGridFee ? tariff.gridTransferAndTaxCents : 0);
    const helsinkiDate = formatHelsinkiDate(g.startMs);

    return {
      start: new Date(g.startMs).toISOString(),
      end: new Date(g.endMs).toISOString(),
      startMs: g.startMs,
      endMs: g.endMs,
      durationHours,
      spotCentsPerKwh: g.spotCentsPerKwh,
      eurPerMwh: g.eurPerMwh,
      spotWithVatCents: Number(spotWithVatCents.toFixed(2)),
      allInCents: Number(allInCents.toFixed(2)),
      displayCents: Number(allInCents.toFixed(2)),
      tier: getTier(spotBase + tariff.retailerMarginCents, tariff),
      helsinkiDate,
      helsinkiTime: formatHelsinkiTime(g.startMs),
      helsinkiEndTime: formatHelsinkiTime(g.endMs),
      isCurrent: nowMs >= g.startMs && nowMs < g.endMs,
      isPast: g.endMs <= nowMs,
      isTomorrow: helsinkiDate === tomorrowStr && helsinkiDate !== todayStr,
    };
  });
}

function isHourInAllowedWindow(
  slotStartMs: number,
  earliestHour: number,
  latestFinishHour: number
): boolean {
  if (earliestHour === 0 && latestFinishHour === 0) {
    return true;
  }
  const { hour } = getHelsinkiHourMinute(slotStartMs);
  if (latestFinishHour > earliestHour) {
    return hour >= earliestHour && hour < latestFinishHour;
  }
  // Overnight window, e.g. 18:00 -> 07:00
  return hour >= earliestHour || hour < latestFinishHour;
}

function formatDurationUntil(targetMs: number, nowMs: number): string {
  const diffMin = Math.max(0, Math.round((targetMs - nowMs) / 60000));
  if (diffMin < 60) {
    return `Starts in ${diffMin}m`;
  }
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  return mins > 0 ? `Starts in ${hours}h ${mins}m` : `Starts in ${hours}h`;
}

export function computeAppliancePlans(
  appliances: Appliance[],
  fineSlots: PricedSlot[],
  nowMs: number
): AppliancePlan[] {
  const upcomingSlots = fineSlots.filter((s) => s.endMs > nowMs);
  const avgSlotMin =
    upcomingSlots.length > 0 ? Math.round(upcomingSlots[0].durationHours * 60) : 15;

  return appliances.map((appliance) => {
    const totalKwh = Number(((appliance.powerKw * appliance.durationMinutes) / 60).toFixed(2));

    if (!appliance.enabled) {
      return {
        appliance,
        status: 'disabled',
        windowStartMs: null,
        windowEndMs: null,
        selectedSlots: [],
        avgDisplayCents: null,
        totalKwh,
        optimalCostEur: null,
        runNowCostEur: null,
        savingsVsNowEur: null,
        savingsVsPeakEur: null,
        startsInLabel: 'Paused',
        windowLabel: 'Disabled',
        exceedsPriceCap: false,
      };
    }

    const neededSlots = Math.max(1, Math.round(appliance.durationMinutes / avgSlotMin));
    const eligible = upcomingSlots.filter((s) =>
      isHourInAllowedWindow(s.startMs, appliance.earliestHour, appliance.latestFinishHour)
    );

    if (eligible.length < neededSlots) {
      return {
        appliance,
        status: 'no-window',
        windowStartMs: null,
        windowEndMs: null,
        selectedSlots: [],
        avgDisplayCents: null,
        totalKwh,
        optimalCostEur: null,
        runNowCostEur: null,
        savingsVsNowEur: null,
        savingsVsPeakEur: null,
        startsInLabel: 'Waiting for tomorrow',
        windowLabel: 'Insufficient future slots',
        exceedsPriceCap: false,
      };
    }

    let bestSlots: PricedSlot[] = [];

    if (appliance.mode === 'contiguous') {
      let bestCostScore = Infinity;
      for (let i = 0; i <= eligible.length - neededSlots; i += 1) {
        const candidate = eligible.slice(i, i + neededSlots);
        // Ensure slots are actually consecutive in time (no gap across separate days' windows)
        let isConsecutive = true;
        for (let j = 1; j < candidate.length; j += 1) {
          if (Math.abs(candidate[j].startMs - candidate[j - 1].endMs) > 60000) {
            isConsecutive = false;
            break;
          }
        }
        if (!isConsecutive) continue;

        const score = candidate.reduce(
          (sum, slot) => sum + slot.displayCents * slot.durationHours,
          0
        );
        if (score < bestCostScore) {
          bestCostScore = score;
          bestSlots = candidate;
        }
      }
    } else {
      // Flexible: pick the cheapest individual slots in chronological order
      const sortedByPrice = [...eligible].sort((a, b) => a.displayCents - b.displayCents);
      bestSlots = sortedByPrice
        .slice(0, neededSlots)
        .sort((a, b) => a.startMs - b.startMs);
    }

    if (bestSlots.length === 0) {
      return {
        appliance,
        status: 'no-window',
        windowStartMs: null,
        windowEndMs: null,
        selectedSlots: [],
        avgDisplayCents: null,
        totalKwh,
        optimalCostEur: null,
        runNowCostEur: null,
        savingsVsNowEur: null,
        savingsVsPeakEur: null,
        startsInLabel: 'Waiting for tomorrow',
        windowLabel: 'No contiguous block',
        exceedsPriceCap: false,
      };
    }

    const selectedSlots: ScheduledSlotRef[] = bestSlots.map((s) => ({
      startMs: s.startMs,
      endMs: s.endMs,
      helsinkiTime: s.helsinkiTime,
      helsinkiEndTime: s.helsinkiEndTime,
      displayCents: s.displayCents,
      slotCostEur: Number(((appliance.powerKw * s.durationHours * s.displayCents) / 100).toFixed(4)),
    }));

    const optimalCostEur = Number(
      selectedSlots.reduce((acc, s) => acc + s.slotCostEur, 0).toFixed(2)
    );

    const avgDisplayCents = Number(
      (
        bestSlots.reduce((acc, s) => acc + s.displayCents, 0) /
        Math.max(1, bestSlots.length)
      ).toFixed(2)
    );

    // Compare against starting immediately right now
    const immediateSlots = upcomingSlots.slice(0, neededSlots);
    const runNowCostEur =
      immediateSlots.length === neededSlots
        ? Number(
            immediateSlots
              .reduce(
                (acc, s) => acc + (appliance.powerKw * s.durationHours * s.displayCents) / 100,
                0
              )
              .toFixed(2)
          )
        : null;

    // Compare against peak slots in eligible horizon
    const peakSlots = [...eligible]
      .sort((a, b) => b.displayCents - a.displayCents)
      .slice(0, neededSlots);
    const peakCostEur = Number(
      peakSlots
        .reduce((acc, s) => acc + (appliance.powerKw * s.durationHours * s.displayCents) / 100, 0)
        .toFixed(2)
    );

    const savingsVsNowEur =
      runNowCostEur !== null ? Number((runNowCostEur - optimalCostEur).toFixed(2)) : null;
    const savingsVsPeakEur = Number((peakCostEur - optimalCostEur).toFixed(2));

    const windowStartMs = selectedSlots[0].startMs;
    const windowEndMs = selectedSlots[selectedSlots.length - 1].endMs;

    const isRunningNow = selectedSlots.some((s) => nowMs >= s.startMs && nowMs < s.endMs);
    const exceedsPriceCap =
      appliance.maxPriceCents !== null && avgDisplayCents > appliance.maxPriceCents;

    let status: AppliancePlan['status'] = isRunningNow ? 'run-now' : 'scheduled';
    if (exceedsPriceCap) {
      status = 'above-cap';
    }

    const startDay = formatHelsinkiDate(windowStartMs);
    const todayDay = formatHelsinkiDate(nowMs);
    const dayPrefix = startDay === todayDay ? '' : 'Tomorrow ';

    const windowLabel =
      appliance.mode === 'contiguous'
        ? `${dayPrefix}${selectedSlots[0].helsinkiTime}–${selectedSlots[selectedSlots.length - 1].helsinkiEndTime}`
        : `${selectedSlots.length} cheapest slots · ${dayPrefix}${selectedSlots[0].helsinkiTime}…`;

    const startsInLabel = isRunningNow
      ? 'Run now'
      : exceedsPriceCap
        ? `Above ${appliance.maxPriceCents}c cap`
        : formatDurationUntil(windowStartMs, nowMs);

    return {
      appliance,
      status,
      windowStartMs,
      windowEndMs,
      selectedSlots,
      avgDisplayCents,
      totalKwh,
      optimalCostEur,
      runNowCostEur,
      savingsVsNowEur,
      savingsVsPeakEur,
      startsInLabel,
      windowLabel,
      exceedsPriceCap,
    };
  });
}

export interface LoadSlotSummary {
  startMs: number;
  endMs: number;
  totalKw: number;
  appliances: string[];
  overFuseLimit: boolean;
}

export function computeLoadBySlot(
  slots: PricedSlot[],
  plans: AppliancePlan[],
  mainFuseLimitKw: number
): Map<number, LoadSlotSummary> {
  const map = new Map<number, LoadSlotSummary>();

  for (const slot of slots) {
    const activeAppliances: string[] = [];
    let totalKw = 0;

    for (const plan of plans) {
      if (plan.status === 'disabled' || plan.status === 'above-cap') continue;
      const overlaps = plan.selectedSlots.some(
        (sel) => sel.startMs < slot.endMs && sel.endMs > slot.startMs
      );
      if (overlaps) {
        totalKw += plan.appliance.powerKw;
        activeAppliances.push(plan.appliance.name);
      }
    }

    map.set(slot.startMs, {
      startMs: slot.startMs,
      endMs: slot.endMs,
      totalKw: Number(totalKw.toFixed(1)),
      appliances: activeAppliances,
      overFuseLimit: totalKw > mainFuseLimitKw,
    });
  }

  return map;
}
