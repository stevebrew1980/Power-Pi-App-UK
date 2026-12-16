import { Download, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AppliancePlan, PricedSlot, TariffSettings } from '../types';
import { computeLoadBySlot, formatUkDayLabel } from '../utils/pricing';

interface ScheduleLedgerViewProps {
  slots: PricedSlot[];
  plans: AppliancePlan[];
  tariff: TariffSettings;
}

type LedgerFilter = 'all' | 'low' | 'peak' | 'scheduled';

export function ScheduleLedgerView({ slots, plans, tariff }: ScheduleLedgerViewProps) {
  const [filter, setFilter] = useState<LedgerFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const loadMap = useMemo(
    () => computeLoadBySlot(slots, plans, tariff.mainFuseLimitKw),
    [slots, plans, tariff.mainFuseLimitKw]
  );

  const filteredSlots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return slots.filter((slot) => {
      const load = loadMap.get(slot.startMs);
      if (filter === 'low' && slot.tier !== 'low') return false;
      if (filter === 'peak' && slot.tier !== 'peak') return false;
      if (filter === 'scheduled' && (!load || load.totalKw <= 0)) return false;

      if (q) {
        const dayStr = formatUkDayLabel(slot.startMs).toLowerCase();
        const appsStr = (load?.appliances ?? []).join(' ').toLowerCase();
        const timeStr = `${slot.helsinkiTime} ${slot.helsinkiEndTime}`.toLowerCase();
        if (!dayStr.includes(q) && !appsStr.includes(q) && !timeStr.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [slots, loadMap, filter, searchQuery]);

  const handleDownloadCsv = () => {
    const headers = [
      'Date (UK)',
      'Start',
      'End',
      'Spot excl. VAT (p/kWh)',
      'Nord Pool (GBP/MWh)',
      'Display Rate (p/kWh)',
      'Tier',
      'Scheduled Appliances',
      'Planned Load (kW)',
    ];
    const rows = filteredSlots.map((slot) => {
      const load = loadMap.get(slot.startMs);
      return [
        slot.helsinkiDate,
        slot.helsinkiTime,
        slot.helsinkiEndTime,
        slot.spotCentsPerKwh.toFixed(3),
        slot.eurPerMwh.toFixed(2),
        slot.displayCents.toFixed(2),
        slot.tier,
        `"${(load?.appliances ?? []).join('; ')}"`,
        (load?.totalKw ?? 0).toFixed(1),
      ].join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nordpool-uk-schedule-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Nord Pool UK Hourly Price & Load Ledger
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Complete breakdown of UK spot prices, VAT-adjusted consumer rates, and scheduled appliances
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadCsv}
          disabled={filteredSlots.length === 0}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" />
          Download CSV
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 bg-slate-50 dark:bg-slate-950/40 border-b border-slate-200 dark:border-slate-800">
        <div
          role="group"
          aria-label="Filter price ledger"
          className="inline-flex items-center p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-lg"
        >
          {(
            [
              { id: 'all', label: 'All Slots' },
              { id: 'low', label: 'Low Price' },
              { id: 'peak', label: 'Peak Only' },
              { id: 'scheduled', label: 'With Appliances' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filter === item.id
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by time or appliance…"
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-sky-500"
          />
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        {filteredSlots.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No slots match the current filter.
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-5">Time (UK)</th>
                <th className="py-2.5 px-4">Date</th>
                <th className="py-2.5 px-4 text-right">Spot Excl. VAT</th>
                <th className="py-2.5 px-4 text-right">Wholesale</th>
                <th className="py-2.5 px-4 text-right">Your Rate</th>
                <th className="py-2.5 px-4">Tier</th>
                <th className="py-2.5 px-4">Planned Appliances</th>
                <th className="py-2.5 px-5 text-right">Load</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {filteredSlots.map((slot) => {
                const load = loadMap.get(slot.startMs);
                return (
                  <tr
                    key={slot.start}
                    className={`transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                      slot.isCurrent
                        ? 'bg-sky-50/70 dark:bg-sky-950/25'
                        : slot.isPast
                          ? 'opacity-60'
                          : ''
                    }`}
                  >
                    <td className="py-2.5 px-5 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {slot.helsinkiTime}–{slot.helsinkiEndTime}
                      {slot.isCurrent ? (
                        <span className="ml-2 text-sky-600 dark:text-sky-400 font-sans font-semibold">
                          Now
                        </span>
                      ) : null}
                    </td>

                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {formatUkDayLabel(slot.startMs)}
                    </td>

                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {slot.spotCentsPerKwh.toFixed(2)} p
                    </td>

                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      £{slot.eurPerMwh.toFixed(1)}/MWh
                    </td>

                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {slot.displayCents.toFixed(2)} p/kWh
                    </td>

                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span
                        className={`font-medium ${
                          slot.tier === 'low'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : slot.tier === 'peak'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {slot.tier === 'low'
                          ? 'Low'
                          : slot.tier === 'peak'
                            ? 'Peak'
                            : 'Moderate'}
                      </span>
                    </td>

                    <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300">
                      {load && load.appliances.length > 0 ? load.appliances.join(' · ') : '—'}
                    </td>

                    <td
                      className={`py-2.5 px-5 text-right font-mono tabular-nums whitespace-nowrap ${
                        load?.overFuseLimit
                          ? 'text-red-600 dark:text-red-400 font-semibold'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {load && load.totalKw > 0 ? `${load.totalKw.toFixed(1)} kW` : '0.0 kW'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
