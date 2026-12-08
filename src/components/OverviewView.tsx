import { useState } from 'react';
import { ArrowUpRight, Sparkles } from 'lucide-react';
import { requestAiBrief } from '../api/client.ts';
import type { AiBriefResponse, BuildingName, CampusStateSnapshot } from '../shared/types.ts';
import { LoadCurveChart } from './LoadCurveChart.tsx';

interface OverviewViewProps {
  snapshot: CampusStateSnapshot;
  onNavigate: (tab: 'overview' | 'optimizer' | 'maintenance' | 'rooms') => void;
}

export function OverviewView({ snapshot, onNavigate }: OverviewViewProps) {
  const [focusArea, setFocusArea] = useState<'overall' | 'energy' | 'utilization' | 'maintenance'>(
    'overall',
  );
  const [brief, setBrief] = useState<AiBriefResponse | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);

  const { lastOptimization, maintenance, rooms, sessions, hourlyLoad } = snapshot;

  const openCriticalCount = maintenance.filter(
    (m) => m.status !== 'Resolved' && m.severity === 'Critical',
  ).length;
  const openWarningCount = maintenance.filter(
    (m) => m.status !== 'Resolved' && m.severity === 'Warning',
  ).length;

  const utilizationDelta = (
    lastOptimization.optimizedSeatUtilizationPct - lastOptimization.baselineSeatUtilizationPct
  ).toFixed(1);

  const buildings: BuildingName[] = [
    'North Engineering',
    'Science Complex',
    'Liberal Arts Hall',
    'Innovation Hub',
  ];

  const buildingStats = buildings.map((building) => {
    const buildingRooms = rooms.filter((r) => r.building === building);
    const roomIds = new Set(buildingRooms.map((r) => r.id));
    const buildingSessions = sessions.filter((s) => roomIds.has(s.assignedRoomId));
    const totalSeats = buildingRooms.reduce((sum, r) => sum + r.capacity, 0) || 1;
    const avgEnroll =
      buildingSessions.length > 0
        ? buildingSessions.reduce((sum, s) => {
            const room = buildingRooms.find((r) => r.id === s.assignedRoomId);
            return sum + (room ? (s.enrolledStudents / room.capacity) * 100 : 0);
          }, 0) / buildingSessions.length
        : 0;
    const baseKw = buildingRooms.reduce((sum, r) => sum + r.basePowerKw, 0);
    const openIssues = maintenance.filter(
      (m) => m.building === building && m.status !== 'Resolved',
    ).length;

    return {
      building,
      roomCount: buildingRooms.length,
      sessionCount: buildingSessions.length,
      avgUtilizationPct: Math.round(avgEnroll * 10) / 10,
      baseKw: Math.round(baseKw * 10) / 10,
      totalSeats,
      openIssues,
    };
  });

  async function handleGenerateBrief() {
    setBriefLoading(true);
    setBriefError(null);
    try {
      const res = await requestAiBrief(focusArea, snapshot);
      setBrief(res.brief);
    } catch (err) {
      setBriefError(err instanceof Error ? err.message : 'Unable to generate AI brief.');
    } finally {
      setBriefLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* 4-Column KPI Strip */}
      <section aria-label="Key campus operational metrics">
        <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Current Seat Utilization</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {lastOptimization.baselineSeatUtilizationPct.toFixed(1)}%
            </p>
            <p className="mt-1 text-xs text-slate-600 tabular-nums">
              Projected {lastOptimization.optimizedSeatUtilizationPct.toFixed(1)}% (+
              {utilizationDelta}%) after consolidation
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Consolidatable Energy</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {lastOptimization.estimatedDailyKwhSaved.toFixed(1)} kWh/day
            </p>
            <p className="mt-1 text-xs text-slate-600 tabular-nums">
              {lastOptimization.consolidatedZoneSlots} idle HVAC zone-slots moved to Eco-Standby
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Projected Cost &amp; CO2e</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              ${lastOptimization.estimatedDailyCostSaved.toFixed(2)}/day
            </p>
            <p className="mt-1 text-xs text-slate-600 tabular-nums">
              {lastOptimization.estimatedDailyCo2KgSaved.toFixed(1)} kg CO2e avoided daily
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Maintenance Risk Queue</p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {openCriticalCount} Critical
            </p>
            <p className="mt-1 text-xs text-slate-600 tabular-nums">
              {openWarningCount} Warning · {sessions.length} active scheduled courses
            </p>
          </div>
        </div>
      </section>

      {/* Main Split: Hourly Load Chart + Building Matrix */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-6 xl:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                24-Hour Campus Electrical Load Forecast
              </h2>
              <p className="mt-0.5 text-sm text-slate-500">
                Baseline scheduled draw versus thermal zone consolidated load profile
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('optimizer')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              Open Optimizer
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="pt-5">
            <LoadCurveChart data={hourlyLoad} />
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-6 xl:col-span-5">
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Building Operations Summary</h2>
              <p className="mt-0.5 text-sm text-slate-500">
                Utilization, base load, and open facility alerts by building
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('rooms')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              View Rooms
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 pr-3">Building</th>
                  <th className="py-2.5 px-2 text-right">Sessions</th>
                  <th className="py-2.5 px-2 text-right">Seat Util</th>
                  <th className="py-2.5 pl-2 text-right">Alerts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {buildingStats.map((row) => (
                  <tr key={row.building} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-3">
                      <div className="font-medium text-slate-900">{row.building}</div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {row.roomCount} rooms · {row.baseKw} kW peak
                      </div>
                    </td>
                    <td className="py-3 px-2 text-right font-mono text-slate-700 tabular-nums">
                      {row.sessionCount}
                    </td>
                    <td className="py-3 px-2 text-right font-mono text-slate-900 tabular-nums">
                      {row.avgUtilizationPct.toFixed(1)}%
                    </td>
                    <td className="py-3 pl-2 text-right">
                      <span
                        className={`text-xs font-medium tabular-nums ${
                          row.openIssues > 0 ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {row.openIssues > 0 ? `${row.openIssues} Open` : 'Nominal'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* AI Operations Strategy Brief */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              AI Operations Decision Brief
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Synthesize live occupancy, HVAC standby potential, and maintenance risk into an
              actionable plan
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              className="flex items-center gap-1 rounded-lg bg-slate-100 p-1"
              role="group"
              aria-label="Brief focus area"
            >
              {(['overall', 'energy', 'utilization', 'maintenance'] as const).map((area) => (
                <button
                  key={area}
                  type="button"
                  onClick={() => setFocusArea(area)}
                  className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                    focusArea === area
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {area}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleGenerateBrief}
              disabled={briefLoading}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {briefLoading ? 'Generating Brief...' : 'Generate Executive Brief'}
            </button>
          </div>
        </div>

        <div className="pt-5" aria-live="polite">
          {briefLoading && (
            <div className="space-y-3" aria-label="Loading brief">
              <div className="h-4 w-3/4 animate-pulse rounded bg-slate-100" />
              <div className="h-4 w-1/2 animate-pulse rounded bg-slate-100" />
              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="h-24 animate-pulse rounded-lg bg-slate-100" />
                <div className="h-24 animate-pulse rounded-lg bg-slate-100" />
                <div className="h-24 animate-pulse rounded-lg bg-slate-100" />
              </div>
            </div>
          )}

          {!briefLoading && briefError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {briefError}
            </div>
          )}

          {!briefLoading && !briefError && !brief && (
            <div className="py-4 text-sm text-slate-600">
              Select a focus area and click <span className="font-medium text-slate-900">Generate Executive Brief</span> to synthesize real-time recommendations from campus telemetry.
            </div>
          )}

          {!briefLoading && !briefError && brief && (
            <div className="space-y-5">
              <p className="text-sm leading-relaxed text-slate-700">{brief.executiveSummary}</p>

              <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-lg border border-slate-200 md:grid-cols-3 md:divide-x md:divide-y-0">
                {brief.topPriorities.map((item, idx) => (
                  <div key={`${item.area}-${idx}`} className="p-4">
                    <p className="text-xs font-semibold text-blue-700">
                      0{idx + 1}. {item.area}
                    </p>
                    <p className="mt-1.5 text-sm font-medium text-slate-900">{item.finding}</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">{item.action}</p>
                    <p className="mt-2 font-mono text-xs font-medium text-emerald-700">
                      Impact: {item.expectedImpact}
                    </p>
                  </div>
                ))}
              </div>

              <p className="text-xs font-medium text-slate-600">{brief.sustainabilityNote}</p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
