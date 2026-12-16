import { useMemo, useState } from 'react';
import type {
  AppliancePlan,
  HorizonFilter,
  PricedSlot,
  PriceResolution,
  TariffSettings,
} from '../types';
import { computeLoadBySlot, formatUkDayLabel } from '../utils/pricing';

interface PriceTimelineChartProps {
  slots: PricedSlot[];
  plans: AppliancePlan[];
  tariff: TariffSettings;
  resolution: PriceResolution;
  horizon: HorizonFilter;
  tomorrowPublished: boolean;
  onResolutionChange: (res: PriceResolution) => void;
  onHorizonChange: (h: HorizonFilter) => void;
  onToggleVat: () => void;
  onToggleGridFee: () => void;
}

export function PriceTimelineChart({
  slots,
  plans,
  tariff,
  resolution,
  horizon,
  tomorrowPublished,
  onResolutionChange,
  onHorizonChange,
  onToggleVat,
  onToggleGridFee,
}: PriceTimelineChartProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const loadMap = useMemo(
    () => computeLoadBySlot(slots, plans, tariff.mainFuseLimitKw),
    [slots, plans, tariff.mainFuseLimitKw]
  );

  const activePlans = useMemo(
    () => plans.filter((p) => p.status !== 'disabled' && p.selectedSlots.length > 0),
    [plans]
  );

  const chartGeometry = useMemo(() => {
    if (slots.length === 0) {
      return { minVal: 0, maxVal: 20, range: 20, zeroRatio: 1 };
    }
    const vals = slots.map((s) => s.displayCents);
    const rawMin = Math.min(0, ...vals);
    const rawMax = Math.max(10, ...vals);
    const padding = Math.max(1, (rawMax - rawMin) * 0.12);
    const minVal = rawMin < 0 ? Math.floor(rawMin - padding) : 0;
    const maxVal = Math.ceil(rawMax + padding);
    const range = Math.max(1, maxVal - minVal);
    const zeroRatio = maxVal / range; // fraction from top to y=0
    return { minVal, maxVal, range, zeroRatio };
  }, [slots]);

  const currentIndex = useMemo(() => slots.findIndex((s) => s.isCurrent), [slots]);
  const inspectedIndex =
    hoveredIndex !== null && hoveredIndex < slots.length
      ? hoveredIndex
      : currentIndex >= 0
        ? currentIndex
        : 0;
  const inspectedSlot = slots[inspectedIndex] ?? null;
  const inspectedLoad = inspectedSlot ? loadMap.get(inspectedSlot.startMs) : undefined;

  const dayBoundaryIndices = useMemo(() => {
    const boundaries: Array<{ index: number; label: string }> = [];
    for (let i = 0; i < slots.length; i += 1) {
      if (i === 0 || slots[i].helsinkiDate !== slots[i - 1].helsinkiDate) {
        boundaries.push({
          index: i,
          label: formatUkDayLabel(slots[i].startMs),
        });
      }
    }
    return boundaries;
  }, [slots]);

  const yTicks = useMemo(() => {
    const { minVal, maxVal } = chartGeometry;
    const stepCount = 4;
    const ticks: number[] = [];
    for (let i = 0; i <= stepCount; i += 1) {
      ticks.push(Number((minVal + ((maxVal - minVal) * i) / stepCount).toFixed(1)));
    }
    return ticks.reverse();
  }, [chartGeometry]);

  const svgWidth = 1000;
  const svgHeight = 250;
  const padTop = 14;
  const padBottom = 26;
  const padLeft = 44;
  const padRight = 12;
  const plotWidth = svgWidth - padLeft - padRight;
  const plotHeight = svgHeight - padTop - padBottom;

  const yForValue = (val: number) => {
    const ratio = (chartGeometry.maxVal - val) / chartGeometry.range;
    return padTop + ratio * plotHeight;
  };

  const zeroY = yForValue(0);

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Day-Ahead Price Timeline (UK)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {tariff.includeVat ? `Incl. ${tariff.vatPercent}% UK VAT` : 'Spot excl. VAT'}
            {' · '}
            {tariff.includeGridFee
              ? `Incl. ${tariff.gridTransferAndTaxCents.toFixed(2)}p network & levies`
              : 'Network charges excluded'}
            {' · '}
            {resolution === '60' ? '1-hour slots' : '15-minute slots'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Horizon selector */}
          <div
            role="group"
            aria-label="Horizon"
            className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700"
          >
            {(
              [
                { id: 'today', label: 'Today' },
                { id: 'tomorrow', label: 'Tomorrow' },
                { id: '48h', label: '48h' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onHorizonChange(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-500 ${
                  horizon === item.id
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Resolution selector */}
          <div
            role="group"
            aria-label="Resolution"
            className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700"
          >
            {(
              [
                { id: '60', label: '1 Hour' },
                { id: '15', label: '15 Min' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onResolutionChange(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-500 ${
                  resolution === item.id
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Quick price composition toggles */}
          <button
            type="button"
            onClick={onToggleVat}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-500 ${
              tariff.includeVat
                ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            VAT {tariff.vatPercent}%
          </button>

          <button
            type="button"
            onClick={onToggleGridFee}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-500 ${
              tariff.includeGridFee
                ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            + Grid Transfer
          </button>
        </div>
      </div>

      {/* Inspected Slot Readout Bar */}
      {inspectedSlot ? (
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-2.5 bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 text-xs">
          <div className="flex flex-wrap items-center gap-3 text-slate-700 dark:text-slate-300">
            <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {formatUkDayLabel(inspectedSlot.startMs)} · {inspectedSlot.helsinkiTime}–
              {inspectedSlot.helsinkiEndTime} UK
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              |
            </span>
            <span className="font-mono tabular-nums">
              Rate:{' '}
              <strong className="text-slate-900 dark:text-slate-100">
                {inspectedSlot.displayCents.toFixed(2)} p/kWh
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              ·
            </span>
            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
              Nord Pool Spot: {inspectedSlot.spotCentsPerKwh.toFixed(2)} p/kWh (
              £{inspectedSlot.eurPerMwh.toFixed(1)}/MWh)
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              ·
            </span>
            <span
              className={`font-medium ${
                inspectedSlot.tier === 'low'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : inspectedSlot.tier === 'peak'
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {inspectedSlot.tier === 'low'
                ? 'Low Price'
                : inspectedSlot.tier === 'peak'
                  ? 'Peak Price'
                  : 'Moderate'}
            </span>
          </div>

          <div className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
            {inspectedLoad && inspectedLoad.totalKw > 0 ? (
              <span
                className={
                  inspectedLoad.overFuseLimit
                    ? 'text-red-600 dark:text-red-400 font-semibold'
                    : 'text-sky-700 dark:text-sky-300 font-medium'
                }
              >
                Planned load: {inspectedLoad.totalKw.toFixed(1)} kW (
                {inspectedLoad.appliances.join(', ')})
                {inspectedLoad.overFuseLimit ? ' — Exceeds fuse limit' : ''}
              </span>
            ) : (
              <span>No appliances scheduled in slot</span>
            )}
          </div>
        </div>
      ) : null}

      {/* Chart Area */}
      <div className="p-5">
        {slots.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg px-4">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              {horizon === 'tomorrow' && !tomorrowPublished
                ? 'Tomorrow’s Nord Pool UK prices are not published yet'
                : 'No price slots in selected horizon'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md">
              Nord Pool N2EX publishes next-day UK electricity prices daily around 09:30–10:30 GMT/BST.
              Switch to Today or 48h to view available slots.
            </p>
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className="w-full h-64 min-w-[640px] select-none"
              role="img"
              aria-label="Nord Pool UK hourly electricity price chart"
              onMouseLeave={() => setHoveredIndex(null)}
            >
              {/* Horizontal grid lines */}
              {yTicks.map((tick) => {
                const y = yForValue(tick);
                return (
                  <g key={tick}>
                    <line
                      x1={padLeft}
                      x2={svgWidth - padRight}
                      y1={y}
                      y2={y}
                      stroke="currentColor"
                      className={
                        tick === 0
                          ? 'text-slate-300 dark:text-slate-700'
                          : 'text-slate-100 dark:text-slate-800/80'
                      }
                      strokeWidth={tick === 0 ? 1.5 : 1}
                    />
                    <text
                      x={padLeft - 6}
                      y={y + 3}
                      textAnchor="end"
                      className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono tabular-nums"
                    >
                      {tick.toFixed(0)}p
                    </text>
                  </g>
                );
              })}

              {/* Day boundary dividers */}
              {dayBoundaryIndices.map((b) => {
                const x = padLeft + (b.index / slots.length) * plotWidth;
                return (
                  <g key={b.label + b.index}>
                    {b.index > 0 ? (
                      <line
                        x1={x}
                        x2={x}
                        y1={padTop}
                        y2={svgHeight - padBottom}
                        stroke="currentColor"
                        strokeDasharray="4 4"
                        className="text-slate-300 dark:text-slate-700"
                        strokeWidth={1}
                      />
                    ) : null}
                    <text
                      x={x + 4}
                      y={padTop + 10}
                      className="fill-slate-500 dark:fill-slate-400 text-[10px] font-medium"
                    >
                      {b.label}
                    </text>
                  </g>
                );
              })}

              {/* Price bars */}
              {slots.map((slot, index) => {
                const slotWidth = plotWidth / slots.length;
                const barGap = slots.length > 50 ? 1 : 2.5;
                const barWidth = Math.max(2, slotWidth - barGap);
                const x = padLeft + index * slotWidth + barGap / 2;
                const valY = yForValue(slot.displayCents);
                const barY = Math.min(valY, zeroY);
                const barHeight = Math.max(2, Math.abs(zeroY - valY));

                const isHovered = hoveredIndex === index;
                const slotLoad = loadMap.get(slot.startMs);
                const hasScheduledAppliance = (slotLoad?.totalKw ?? 0) > 0;

                let fillClass = 'fill-amber-500/85 dark:fill-amber-500/80';
                if (slot.tier === 'low') {
                  fillClass = 'fill-emerald-500/90 dark:fill-emerald-500/85';
                } else if (slot.tier === 'peak') {
                  fillClass = 'fill-red-500/85 dark:fill-red-500/80';
                }

                if (slot.isPast && !slot.isCurrent) {
                  fillClass = 'fill-slate-300 dark:fill-slate-700';
                }

                if (slot.isCurrent) {
                  fillClass = 'fill-sky-600 dark:fill-sky-400';
                }

                return (
                  <g
                    key={slot.start}
                    onMouseEnter={() => setHoveredIndex(index)}
                    className="cursor-crosshair"
                  >
                    {/* Invisible full-height hover column */}
                    <rect
                      x={padLeft + index * slotWidth}
                      y={padTop}
                      width={slotWidth}
                      height={plotHeight}
                      fill={isHovered ? 'rgba(14, 165, 233, 0.08)' : 'transparent'}
                    />

                    <rect
                      x={x}
                      y={barY}
                      width={barWidth}
                      height={barHeight}
                      rx={slots.length > 60 ? 1 : 2}
                      className={`${fillClass} transition-opacity duration-150 ${
                        hoveredIndex !== null && !isHovered ? 'opacity-70' : 'opacity-100'
                      }`}
                    />

                    {/* Scheduled appliance marker strip along X baseline */}
                    {hasScheduledAppliance ? (
                      <rect
                        x={x}
                        y={svgHeight - padBottom + 3}
                        width={barWidth}
                        height={4}
                        rx={1}
                        className={
                          slotLoad?.overFuseLimit
                            ? 'fill-red-600 dark:fill-red-400'
                            : 'fill-sky-500 dark:fill-sky-400'
                        }
                      />
                    ) : null}

                    {/* Current slot outline highlight */}
                    {slot.isCurrent ? (
                      <line
                        x1={x + barWidth / 2}
                        x2={x + barWidth / 2}
                        y1={padTop}
                        y2={svgHeight - padBottom}
                        stroke="currentColor"
                        className="text-sky-600 dark:text-sky-400"
                        strokeWidth={1.25}
                        strokeDasharray="2 2"
                      />
                    ) : null}

                    {/* X-axis labels every few slots */}
                    {(() => {
                      const step = slots.length > 96 ? 16 : slots.length > 48 ? 8 : slots.length > 24 ? 6 : 3;
                      if (index % step !== 0) return null;
                      return (
                        <text
                          x={x + barWidth / 2}
                          y={svgHeight - 6}
                          textAnchor="middle"
                          className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono tabular-nums"
                        >
                          {slot.helsinkiTime}
                        </text>
                      );
                    })()}
                  </g>
                );
              })}
            </svg>
          </div>
        )}

        {/* Legend + Appliance Swimlanes */}
        <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
              Low (≤ {tariff.lowThresholdCents.toFixed(1)}p)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" />
              Moderate
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-red-500 inline-block" />
              Peak (≥ {tariff.peakThresholdCents.toFixed(1)}p)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-sky-600 dark:bg-sky-400 inline-block" />
              Current Slot
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-1 rounded-xs bg-sky-500 inline-block" />
              Planned Appliance Run
            </span>
          </div>

          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {activePlans.length} active appliances scheduled
          </span>
        </div>
      </div>
    </section>
  );
}
