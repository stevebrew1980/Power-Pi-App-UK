import { AlertTriangle, CheckCircle2, Edit3, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useMemo } from 'react';
import type {
  Appliance,
  AppliancePlan,
  IoConfig,
  IoStatusResponse,
  PricedSlot,
  TariffSettings,
} from '../types';
import { computeLoadBySlot } from '../utils/pricing';

interface AppliancePlannerViewProps {
  plans: AppliancePlan[];
  upcomingHourlySlots: PricedSlot[];
  tariff: TariffSettings;
  ioConfig: IoConfig;
  ioStatus: IoStatusResponse | null;
  onAddClick: () => void;
  onEditClick: (appliance: Appliance) => void;
  onDeleteClick: (id: string) => void;
  onToggleAppliance: (id: string) => void;
}

export function AppliancePlannerView({
  plans,
  upcomingHourlySlots,
  tariff,
  ioConfig,
  ioStatus,
  onAddClick,
  onEditClick,
  onDeleteClick,
  onToggleAppliance,
}: AppliancePlannerViewProps) {
  const timelineSlots = useMemo(() => upcomingHourlySlots.slice(0, 24), [upcomingHourlySlots]);

  const loadBySlot = useMemo(
    () => computeLoadBySlot(timelineSlots, plans, tariff.mainFuseLimitKw),
    [timelineSlots, plans, tariff.mainFuseLimitKw]
  );

  const peakPlannedLoadKw = useMemo(() => {
    let peak = 0;
    for (const summary of loadBySlot.values()) {
      if (summary.totalKw > peak) peak = summary.totalKw;
    }
    return peak;
  }, [loadBySlot]);

  const overloadCount = useMemo(() => {
    let count = 0;
    for (const summary of loadBySlot.values()) {
      if (summary.overFuseLimit) count += 1;
    }
    return count;
  }, [loadBySlot]);

  const totalCostEur = useMemo(() => {
    return plans.reduce((acc, p) => acc + (p.optimalCostEur ?? 0), 0);
  }, [plans]);

  const totalKwh = useMemo(() => {
    return plans
      .filter((p) => p.status !== 'disabled')
      .reduce((acc, p) => acc + p.totalKwh, 0);
  }, [plans]);

  return (
    <div className="space-y-6">
      {/* Main Fuse Guard & Summary Strip */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-5">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Total Planned Energy
          </span>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {totalKwh.toFixed(1)} kWh
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Estimated cost: £{totalCostEur.toFixed(2)}
          </p>
        </div>

        <div className="p-5">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Peak Simultaneous Load
          </span>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold font-mono tabular-nums ${
                overloadCount > 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {peakPlannedLoadKw.toFixed(1)} kW
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              / {tariff.mainFuseLimitKw.toFixed(1)} kW fuse
            </span>
          </div>
          <p className="mt-1 text-xs">
            {overloadCount > 0 ? (
              <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-medium">
                <AlertTriangle className="w-3.5 h-3.5" />
                {overloadCount} hour(s) exceed fuse limit
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                <ShieldCheck className="w-3.5 h-3.5" />
                Within household main fuse capacity
              </span>
            )}
          </p>
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Managed Loads
            </span>
            <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {plans.filter((p) => p.appliance.enabled).length} / {plans.length}
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Active in next 24–48h cycle
            </p>
          </div>
          <button
            type="button"
            onClick={onAddClick}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-500"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Appliance
          </button>
        </div>
      </section>

      {/* 24h Optimal Allocation Matrix (Gantt) */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Next 24 Hours Allocation Matrix
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Highlighted cells show the lowest-priced operating slots assigned to each load
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            UK (Europe/London)
          </span>
        </div>

        {timelineSlots.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Waiting for Nord Pool UK hourly slots to compute allocation matrix.
          </div>
        ) : (
          <div className="overflow-x-auto p-5">
            <table className="w-full border-collapse min-w-[760px]">
              <thead>
                <tr>
                  <th className="text-left text-xs font-medium text-slate-500 dark:text-slate-400 pb-3 pr-4 w-48">
                    Appliance
                  </th>
                  {timelineSlots.map((slot) => (
                    <th
                      key={slot.start}
                      className="text-center text-[10px] font-mono tabular-nums font-medium text-slate-500 dark:text-slate-400 pb-2 px-0.5"
                    >
                      <div>{slot.helsinkiTime.slice(0, 2)}</div>
                      <div
                        className={`text-[9px] mt-0.5 ${
                          slot.tier === 'low'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : slot.tier === 'peak'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-slate-400'
                        }`}
                      >
                        {slot.displayCents.toFixed(0)}p
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {plans.map((plan) => (
                  <tr key={plan.appliance.id} className={!plan.appliance.enabled ? 'opacity-45' : ''}>
                    <td className="py-2.5 pr-4">
                      <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate max-w-[180px]">
                        {plan.appliance.name}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {plan.appliance.powerKw.toFixed(1)} kW
                      </div>
                    </td>
                    {timelineSlots.map((slot) => {
                      const activeInSlot =
                        plan.status !== 'disabled' &&
                        plan.status !== 'above-cap' &&
                        plan.selectedSlots.some(
                          (sel) => sel.startMs < slot.endMs && sel.endMs > slot.startMs
                        );
                      const slotLoad = loadBySlot.get(slot.startMs);
                      const isOverFuse = activeInSlot && slotLoad?.overFuseLimit;

                      return (
                        <td key={slot.start} className="py-2.5 px-0.5">
                          <div
                            title={`${plan.appliance.name} · ${slot.helsinkiTime}–${slot.helsinkiEndTime} (${slot.displayCents.toFixed(2)} p/kWh)`}
                            className={`h-6 rounded-xs transition-colors ${
                              activeInSlot
                                ? isOverFuse
                                  ? 'bg-red-500 dark:bg-red-500'
                                  : slot.isCurrent
                                    ? 'bg-emerald-500 dark:bg-emerald-500'
                                    : 'bg-sky-600 dark:bg-sky-500'
                                : 'bg-slate-100 dark:bg-slate-800/70'
                            }`}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}

                {/* Combined kW Load Footer Row */}
                <tr className="border-t border-slate-200 dark:border-slate-700">
                  <td className="pt-3 pr-4 text-xs font-medium text-slate-700 dark:text-slate-300">
                    Combined Load (kW)
                  </td>
                  {timelineSlots.map((slot) => {
                    const summary = loadBySlot.get(slot.startMs);
                    const kw = summary?.totalKw ?? 0;
                    return (
                      <td
                        key={slot.start}
                        className={`pt-3 text-center text-[10px] font-mono tabular-nums ${
                          summary?.overFuseLimit
                            ? 'text-red-600 dark:text-red-400 font-bold'
                            : kw > 0
                              ? 'text-slate-700 dark:text-slate-300 font-medium'
                              : 'text-slate-300 dark:text-slate-700'
                        }`}
                      >
                        {kw > 0 ? kw.toFixed(0) : '0'}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Appliance Configuration Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Appliances & Cost Comparison
          </h2>
        </div>

        {plans.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              No appliances configured yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Add your EV charger, immersion heater, or household loads to optimize against Nord Pool UK prices.
            </p>
            <button
              type="button"
              onClick={onAddClick}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add First Appliance
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {plans.map((plan) => {
              const { appliance } = plan;
              const windowRule =
                appliance.earliestHour === 0 && appliance.latestFinishHour === 0
                  ? 'Anytime (24/7)'
                  : `${String(appliance.earliestHour).padStart(2, '0')}:00–${String(appliance.latestFinishHour).padStart(2, '0')}:00`;

              return (
                <div
                  key={appliance.id}
                  className="p-5 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <div className="min-w-[220px]">
                    <div className="flex items-center gap-2.5">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {appliance.name}
                      </span>
                      {plan.status === 'run-now' ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Run now
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                      {appliance.powerKw.toFixed(1)} kW · {appliance.durationMinutes} min ({plan.totalKwh} kWh) ·{' '}
                      {appliance.mode === 'contiguous' ? 'Contiguous' : 'Cheapest slots'} · {windowRule}
                      {appliance.maxPriceCents !== null ? ` · Cap ≤ ${appliance.maxPriceCents}p` : ''}
                      {appliance.relayChannel !== null
                        ? (() => {
                            const chCfg = ioConfig.channels.find(
                              (c) => c.channelNumber === appliance.relayChannel
                            );
                            const chRt = ioStatus?.channels.find(
                              (c) => c.channelNumber === appliance.relayChannel
                            );
                            const gpioLabel = chCfg ? `GPIO ${chCfg.gpioPin}` : '';
                            const stateLabel = chRt ? (chRt.energized ? 'ON' : 'OFF') : 'Auto';
                            return ` · Relay CH${appliance.relayChannel} (${gpioLabel} · ${stateLabel})`;
                          })()
                        : ' · Advisory only'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-6 text-xs font-mono tabular-nums">
                    <div>
                      <div className="text-slate-400 dark:text-slate-500 text-[11px]">Optimal Window</div>
                      <div className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">
                        {plan.windowLabel}
                      </div>
                    </div>

                    <div>
                      <div className="text-slate-400 dark:text-slate-500 text-[11px]">Optimal Cost</div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                        {plan.optimalCostEur !== null ? `£${plan.optimalCostEur.toFixed(2)}` : '—'}
                      </div>
                    </div>

                    <div>
                      <div className="text-slate-400 dark:text-slate-500 text-[11px]">If Run Now</div>
                      <div className="text-slate-600 dark:text-slate-400 mt-0.5">
                        {plan.runNowCostEur !== null ? `£${plan.runNowCostEur.toFixed(2)}` : '—'}
                      </div>
                    </div>

                    <div>
                      <div className="text-slate-400 dark:text-slate-500 text-[11px]">Saved vs Peak</div>
                      <div className="text-emerald-600 dark:text-emerald-400 font-medium mt-0.5">
                        {plan.savingsVsPeakEur !== null ? `£${plan.savingsVsPeakEur.toFixed(2)}` : '—'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onToggleAppliance(appliance.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                        appliance.enabled
                          ? 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          : 'border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/30'
                      }`}
                    >
                      {appliance.enabled ? 'Pause' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditClick(appliance)}
                      aria-label={`Edit ${appliance.name}`}
                      className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteClick(appliance.id)}
                      aria-label={`Delete ${appliance.name}`}
                      className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
