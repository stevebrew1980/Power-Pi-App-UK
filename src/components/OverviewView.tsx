import { ArrowDownRight, ArrowRight, CheckCircle2, Clock, PauseCircle, PlayCircle } from 'lucide-react';
import { useMemo } from 'react';
import type {
  AppliancePlan,
  HorizonFilter,
  IoStatusResponse,
  PricedSlot,
  PriceResolution,
  TariffSettings,
} from '../types';
import { PriceTimelineChart } from './PriceTimelineChart';

interface OverviewViewProps {
  visibleSlots: PricedSlot[];
  allSlots: PricedSlot[];
  plans: AppliancePlan[];
  tariff: TariffSettings;
  ioStatus: IoStatusResponse | null;
  resolution: PriceResolution;
  horizon: HorizonFilter;
  tomorrowPublished: boolean;
  onResolutionChange: (res: PriceResolution) => void;
  onHorizonChange: (h: HorizonFilter) => void;
  onToggleVat: () => void;
  onToggleGridFee: () => void;
  onToggleAppliance: (id: string) => void;
  onNavigateToPlanner: () => void;
}

export function OverviewView({
  visibleSlots,
  allSlots,
  plans,
  tariff,
  ioStatus,
  resolution,
  horizon,
  tomorrowPublished,
  onResolutionChange,
  onHorizonChange,
  onToggleVat,
  onToggleGridFee,
  onToggleAppliance,
  onNavigateToPlanner,
}: OverviewViewProps) {
  const currentSlot = useMemo(() => allSlots.find((s) => s.isCurrent) ?? null, [allSlots]);

  const remainingTodayStats = useMemo(() => {
    const upcoming = allSlots.filter((s) => !s.isPast && !s.isTomorrow);
    if (upcoming.length === 0) return null;
    const avg = upcoming.reduce((acc, s) => acc + s.displayCents, 0) / upcoming.length;
    const min = upcoming.reduce((best, s) => (s.displayCents < best.displayCents ? s : best), upcoming[0]);
    const max = upcoming.reduce((worst, s) => (s.displayCents > worst.displayCents ? s : worst), upcoming[0]);
    return { avg, min, max };
  }, [allSlots]);

  // Find cheapest upcoming 3-hour contiguous window across available upcoming slots
  const cheapest3hWindow = useMemo(() => {
    const upcoming = allSlots.filter((s) => !s.isPast);
    if (upcoming.length === 0) return null;
    const slotDurationMin = Math.round(upcoming[0].durationHours * 60);
    const needed = Math.max(1, Math.round(180 / slotDurationMin));
    if (upcoming.length < needed) return null;

    let bestAvg = Infinity;
    let bestStart: PricedSlot | null = null;
    let bestEnd: PricedSlot | null = null;
    for (let i = 0; i <= upcoming.length - needed; i += 1) {
      const slice = upcoming.slice(i, i + needed);
      const avg = slice.reduce((acc, s) => acc + s.displayCents, 0) / slice.length;
      if (avg < bestAvg) {
        bestAvg = avg;
        bestStart = slice[0];
        bestEnd = slice[slice.length - 1];
      }
    }
    if (!bestStart || !bestEnd) return null;
    return {
      avg: bestAvg,
      label: `${bestStart.isTomorrow ? 'Tomorrow ' : ''}${bestStart.helsinkiTime}–${bestEnd.helsinkiEndTime}`,
    };
  }, [allSlots]);

  const totalSavingsVsNow = useMemo(() => {
    let sum = 0;
    for (const plan of plans) {
      if (plan.status === 'disabled' || plan.savingsVsNowEur === null) continue;
      if (plan.savingsVsNowEur > 0) sum += plan.savingsVsNowEur;
    }
    return Number(sum.toFixed(2));
  }, [plans]);

  const runNowCount = useMemo(
    () => plans.filter((p) => p.status === 'run-now').length,
    [plans]
  );

  const sortedPlans = useMemo(() => {
    const rank: Record<AppliancePlan['status'], number> = {
      'run-now': 0,
      scheduled: 1,
      'above-cap': 2,
      'no-window': 3,
      disabled: 4,
    };
    return [...plans].sort((a, b) => rank[a.status] - rank[b.status]);
  }, [plans]);

  return (
    <div className="space-y-6">
      {/* 4-Column KPI Strip — single flat bordered container with hairline dividers */}
      <section
        aria-label="Key electricity price metrics"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800"
      >
        <div className="p-5">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>Current UK Rate</span>
            <span className="font-mono tabular-nums">
              {currentSlot ? `${currentSlot.helsinkiTime}–${currentSlot.helsinkiEndTime}` : 'Live'}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
              {currentSlot ? currentSlot.displayCents.toFixed(2) : '—'}
            </span>
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">p/kWh</span>
          </div>
          <p className="mt-2 text-xs font-medium">
            {currentSlot ? (
              <span
                className={
                  currentSlot.tier === 'low'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : currentSlot.tier === 'peak'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-amber-600 dark:text-amber-400'
                }
              >
                {currentSlot.tier === 'low'
                  ? 'Low price · Good to run loads'
                  : currentSlot.tier === 'peak'
                    ? 'Peak price · Defer heavy loads'
                    : 'Moderate price'}
              </span>
            ) : (
              <span className="text-slate-400">Fetching live Nord Pool UK slot</span>
            )}
          </p>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>Remaining Today Avg</span>
            <span className="font-mono tabular-nums">UK Spot</span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
              {remainingTodayStats ? remainingTodayStats.avg.toFixed(2) : '—'}
            </span>
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">p/kWh</span>
          </div>
          <p className="mt-2 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {remainingTodayStats
              ? `Low ${remainingTodayStats.min.displayCents.toFixed(1)}p (${remainingTodayStats.min.helsinkiTime}) · High ${remainingTodayStats.max.displayCents.toFixed(1)}p`
              : 'No remaining slots today'}
          </p>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>Cheapest 3h Window</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-medium">Optimal</span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
              {cheapest3hWindow ? cheapest3hWindow.avg.toFixed(2) : '—'}
            </span>
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">p/kWh</span>
          </div>
          <p className="mt-2 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
            {cheapest3hWindow ? cheapest3hWindow.label : 'Awaiting horizon data'}
          </p>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>Planned Savings vs Now</span>
            <span className="font-mono tabular-nums">{runNowCount} active now</span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold font-mono tabular-nums tracking-tight text-emerald-600 dark:text-emerald-400">
              {totalSavingsVsNow > 0 ? `£${totalSavingsVsNow.toFixed(2)}` : '£0.00'}
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Estimated savings by shifting enabled loads
          </p>
        </div>
      </section>

      {/* Main Interactive Price Timeline */}
      <PriceTimelineChart
        slots={visibleSlots}
        plans={plans}
        tariff={tariff}
        resolution={resolution}
        horizon={horizon}
        tomorrowPublished={tomorrowPublished}
        onResolutionChange={onResolutionChange}
        onHorizonChange={onHorizonChange}
        onToggleVat={onToggleVat}
        onToggleGridFee={onToggleGridFee}
      />

      {/* Appliance Action Dispatch Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Smart Appliance Dispatch
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Lowest-cost operating windows calculated from your day-ahead UK schedule
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateToPlanner}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/50 border border-sky-200 dark:border-sky-800 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-500"
          >
            Configure Appliances
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-5">Appliance</th>
                <th className="py-3 px-4">Recommendation</th>
                <th className="py-3 px-4">Optimal Window (UK)</th>
                <th className="py-3 px-4 text-right">Avg Rate</th>
                <th className="py-3 px-4 text-right">Est. Cost</th>
                <th className="py-3 px-4 text-right">Saved vs Now</th>
                <th className="py-3 px-5 text-right">Active</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
              {sortedPlans.map((plan) => {
                const { appliance } = plan;
                return (
                  <tr
                    key={appliance.id}
                    className={`transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                      !appliance.enabled ? 'opacity-55' : ''
                    }`}
                  >
                    <td className="py-3 px-5">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {appliance.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {appliance.powerKw.toFixed(1)} kW · {(appliance.durationMinutes / 60).toFixed(1)}h ·{' '}
                        {appliance.mode === 'contiguous' ? 'Contiguous' : 'Flexible slots'}
                        {appliance.relayChannel !== null
                          ? (() => {
                              const rt = ioStatus?.channels.find(
                                (c) => c.channelNumber === appliance.relayChannel
                              );
                              return ` · Relay CH${appliance.relayChannel} ${
                                rt ? (rt.energized ? 'ON' : 'OFF') : 'Auto'
                              }`;
                            })()
                          : ''}
                      </div>
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      {plan.status === 'run-now' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          Run now
                        </span>
                      ) : plan.status === 'scheduled' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 dark:text-sky-400">
                          <Clock className="w-4 h-4 shrink-0" />
                          {plan.startsInLabel}
                        </span>
                      ) : plan.status === 'above-cap' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                          <Clock className="w-4 h-4 shrink-0" />
                          {plan.startsInLabel}
                        </span>
                      ) : plan.status === 'no-window' ? (
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {plan.startsInLabel}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400 dark:text-slate-500">Paused</span>
                      )}
                    </td>

                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {plan.windowLabel}
                    </td>

                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {plan.avgDisplayCents !== null ? `${plan.avgDisplayCents.toFixed(2)} p` : '—'}
                    </td>

                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {plan.optimalCostEur !== null ? `£${plan.optimalCostEur.toFixed(2)}` : '—'}
                    </td>

                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                      {plan.savingsVsNowEur !== null && plan.savingsVsNowEur > 0.01 ? (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                          <ArrowDownRight className="w-3.5 h-3.5" />
                          £{plan.savingsVsNowEur.toFixed(2)}
                        </span>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">£0.00</span>
                      )}
                    </td>

                    <td className="py-3 px-5 text-right">
                      <button
                        type="button"
                        onClick={() => onToggleAppliance(appliance.id)}
                        aria-label={appliance.enabled ? `Pause ${appliance.name}` : `Enable ${appliance.name}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-500"
                      >
                        {appliance.enabled ? (
                          <>
                            <PauseCircle className="w-3.5 h-3.5 text-slate-500" />
                            Active
                          </>
                        ) : (
                          <>
                            <PlayCircle className="w-3.5 h-3.5 text-slate-400" />
                            Paused
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
