import { useState } from 'react';
import type { HourlyLoadPoint } from '../shared/types.ts';

interface LoadCurveChartProps {
  data: HourlyLoadPoint[];
}

export function LoadCurveChart({ data }: LoadCurveChartProps) {
  const [activeIndex, setActiveIndex] = useState<number>(2);

  if (data.length === 0) {
    return (
      <div className="py-12 text-center text-sm text-slate-500">
        No hourly load telemetry available.
      </div>
    );
  }

  const width = 680;
  const height = 240;
  const padLeft = 48;
  const padRight = 20;
  const padTop = 20;
  const padBottom = 34;

  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxKw = Math.max(
    60,
    ...data.map((d) => Math.max(d.baselineKw, d.optimizedKw)),
  );
  const yCeiling = Math.ceil(maxKw / 20) * 20;

  const xFor = (idx: number) =>
    data.length === 1 ? padLeft + plotW / 2 : padLeft + (idx / (data.length - 1)) * plotW;
  const yFor = (kw: number) => padTop + plotH - (kw / yCeiling) * plotH;

  const baselinePath = data
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(pt.baselineKw).toFixed(1)}`)
    .join(' ');

  const optimizedPath = data
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(pt.optimizedKw).toFixed(1)}`)
    .join(' ');

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => Math.round(yCeiling * ratio));
  const safeIdx = Math.min(activeIndex, data.length - 1);
  const activePoint = data[safeIdx];
  const activeDelta = Math.max(0, activePoint.baselineKw - activePoint.optimizedKw).toFixed(1);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
        <div className="flex items-center gap-5">
          <span className="inline-flex items-center gap-2 font-medium text-slate-700">
            <span className="inline-block h-0.5 w-4 bg-slate-400" aria-hidden="true" />
            Baseline Load (kW)
          </span>
          <span className="inline-flex items-center gap-2 font-medium text-blue-700">
            <span className="inline-block h-0.5 w-4 bg-blue-700" aria-hidden="true" />
            Optimized Load (kW)
          </span>
        </div>
        <div className="font-mono tabular-nums text-slate-700" aria-live="polite">
          {activePoint.hour} — Baseline {activePoint.baselineKw.toFixed(1)} kW · Optimized{' '}
          {activePoint.optimizedKw.toFixed(1)} kW · Saved {activeDelta} kW
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-60 w-full min-w-[480px]"
          role="img"
          aria-label="Campus hourly electrical load comparison between baseline schedule and thermal zone optimized schedule"
        >
          {yTicks.map((tick) => {
            const y = yFor(tick);
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="#E2E8F0"
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 text-[11px] font-mono tabular-nums"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          <path
            d={baselinePath}
            fill="none"
            stroke="#94A3B8"
            strokeWidth="2"
            strokeDasharray="5 4"
          />
          <path d={optimizedPath} fill="none" stroke="#1D4ED8" strokeWidth="2.5" />

          {data.map((pt, i) => {
            const cx = xFor(i);
            const cyBase = yFor(pt.baselineKw);
            const cyOpt = yFor(pt.optimizedKw);
            const isSelected = i === safeIdx;

            return (
              <g key={pt.hour}>
                {isSelected && (
                  <line
                    x1={cx}
                    y1={padTop}
                    x2={cx}
                    y2={padTop + plotH}
                    stroke="#CBD5E1"
                    strokeWidth="1"
                  />
                )}
                <circle
                  cx={cx}
                  cy={cyBase}
                  r={isSelected ? 4.5 : 3}
                  fill="#94A3B8"
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                />
                <circle
                  cx={cx}
                  cy={cyOpt}
                  r={isSelected ? 5.5 : 3.5}
                  fill="#1D4ED8"
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                />
                <text
                  x={cx}
                  y={height - 10}
                  textAnchor="middle"
                  className={`text-[11px] font-mono tabular-nums ${
                    isSelected ? 'fill-slate-900 font-semibold' : 'fill-slate-500'
                  }`}
                >
                  {pt.hour}
                </text>
                <rect
                  x={cx - plotW / (data.length * 2)}
                  y={padTop}
                  width={plotW / data.length}
                  height={plotH + 20}
                  fill="transparent"
                  className="cursor-pointer"
                  tabIndex={0}
                  role="button"
                  aria-label={`${pt.hour}: Baseline ${pt.baselineKw} kW, Optimized ${pt.optimizedKw} kW`}
                  onMouseEnter={() => setActiveIndex(i)}
                  onFocus={() => setActiveIndex(i)}
                  onClick={() => setActiveIndex(i)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight') {
                      setActiveIndex(Math.min(data.length - 1, i + 1));
                    } else if (e.key === 'ArrowLeft') {
                      setActiveIndex(Math.max(0, i - 1));
                    }
                  }}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
