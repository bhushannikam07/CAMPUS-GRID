import { useMemo, useState, type FormEvent } from 'react';
import { Plus, Search, Sparkles, X } from 'lucide-react';
import {
  createMaintenanceReading,
  requestAiDiagnosis,
  updateMaintenanceTicketStatus,
} from '../api/client.ts';
import type {
  AiDiagnosisResponse,
  BuildingName,
  CampusStateSnapshot,
  MaintenanceAsset,
  MaintenanceCategory,
  MaintenanceSeverity,
  MaintenanceStatus,
} from '../shared/types.ts';

interface MaintenanceViewProps {
  snapshot: CampusStateSnapshot;
  onSnapshotChange: (next: CampusStateSnapshot) => void;
  onStatusMessage: (msg: string) => void;
}

const BUILDINGS: BuildingName[] = [
  'North Engineering',
  'Science Complex',
  'Liberal Arts Hall',
  'Innovation Hub',
];

const CATEGORIES: MaintenanceCategory[] = ['HVAC', 'Electrical', 'LabSafety', 'AVSystems'];

export function MaintenanceView({
  snapshot,
  onSnapshotChange,
  onStatusMessage,
}: MaintenanceViewProps) {
  const [severityFilter, setSeverityFilter] = useState<'All' | MaintenanceSeverity>('All');
  const [search, setSearch] = useState('');
  const [selectedAsset, setSelectedAsset] = useState<MaintenanceAsset | null>(
    snapshot.maintenance[0] ?? null,
  );
  const [diagnoses, setDiagnoses] = useState<Record<string, AiDiagnosisResponse>>({});
  const [diagLoadingId, setDiagLoadingId] = useState<string | null>(null);
  const [diagError, setDiagError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [assetCode, setAssetCode] = useState('');
  const [assetName, setAssetName] = useState('');
  const [building, setBuilding] = useState<BuildingName>('Science Complex');
  const [hvacZone, setHvacZone] = useState('SCI-Z1');
  const [category, setCategory] = useState<MaintenanceCategory>('HVAC');
  const [thermalDriftC, setThermalDriftC] = useState(4.5);
  const [powerAnomalyPct, setPowerAnomalyPct] = useState(22);
  const [impactedClassHours24h, setImpactedClassHours24h] = useState(6);
  const [criticalityWeight, setCriticalityWeight] = useState(4);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.maintenance.filter((asset) => {
      if (severityFilter !== 'All' && asset.severity !== severityFilter) return false;
      if (!q) return true;
      return (
        asset.assetCode.toLowerCase().includes(q) ||
        asset.assetName.toLowerCase().includes(q) ||
        asset.building.toLowerCase().includes(q) ||
        asset.hvacZone.toLowerCase().includes(q)
      );
    });
  }, [snapshot.maintenance, severityFilter, search]);

  async function handleStatusChange(asset: MaintenanceAsset, status: MaintenanceStatus) {
    try {
      const res = await updateMaintenanceTicketStatus(asset.id, status);
      onSnapshotChange(res.snapshot);
      if (selectedAsset?.id === asset.id) {
        setSelectedAsset(res.asset);
      }
      onStatusMessage(`Updated ${asset.assetCode} status to ${status}.`);
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : 'Unable to update status.');
    }
  }

  async function handleDiagnose(asset: MaintenanceAsset) {
    setSelectedAsset(asset);
    setDiagLoadingId(asset.id);
    setDiagError(null);
    try {
      const res = await requestAiDiagnosis(asset.id, asset);
      setDiagnoses((prev) => ({ ...prev, [asset.id]: res.diagnosis }));
      onStatusMessage(`Generated root-cause diagnosis for ${asset.assetCode}.`);
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : 'Failed to run AI diagnosis.');
    } finally {
      setDiagLoadingId(null);
    }
  }

  async function handleLogReading(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await createMaintenanceReading({
        assetCode,
        assetName,
        building,
        hvacZone,
        category,
        thermalDriftC,
        powerAnomalyPct,
        impactedClassHours24h,
        criticalityWeight,
      });
      onSnapshotChange(res.snapshot);
      setSelectedAsset(res.asset);
      setModalOpen(false);
      setAssetCode('');
      setAssetName('');
      onStatusMessage(
        `Logged ${res.asset.assetCode} with priority score ${res.asset.priorityScore}/100 (${res.asset.severity}).`,
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to log sensor reading.');
    } finally {
      setSubmitting(false);
    }
  }

  function severityStyle(severity: MaintenanceSeverity) {
    if (severity === 'Critical') return 'text-red-700 font-semibold';
    if (severity === 'Warning') return 'text-amber-700 font-semibold';
    return 'text-emerald-700 font-medium';
  }

  const activeAsset =
    snapshot.maintenance.find((m) => m.id === selectedAsset?.id) ?? filteredAssets[0] ?? null;
  const activeDiagnosis = activeAsset ? diagnoses[activeAsset.id] : undefined;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Maintenance Queue */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 xl:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Predictive Maintenance Priority Queue
              </h2>
              <p className="mt-0.5 text-sm text-slate-500">
                Ranked deterministically by thermal drift, power anomaly, class impact, and asset
                criticality
              </p>
            </div>
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Log Sensor Reading
            </button>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full max-w-xs">
              <Search
                className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search asset or zone..."
                aria-label="Search maintenance assets"
                className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div
              className="flex items-center gap-1 rounded-lg bg-slate-100 p-1"
              role="group"
              aria-label="Filter by severity"
            >
              {(['All', 'Critical', 'Warning', 'Nominal'] as const).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setSeverityFilter(sev)}
                  className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    severityFilter === sev
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {sev}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 pr-3">Asset</th>
                  <th className="py-3 px-2 text-right">Score</th>
                  <th className="py-3 px-2">Severity</th>
                  <th className="py-3 px-2">Status</th>
                  <th className="py-3 pl-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAssets.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-sm text-slate-500">
                      No maintenance records match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredAssets.map((asset) => {
                    const isSelected = activeAsset?.id === asset.id;
                    return (
                      <tr
                        key={asset.id}
                        className={`transition-colors ${
                          isSelected ? 'bg-blue-50/50' : 'hover:bg-slate-50/70'
                        }`}
                      >
                        <td className="py-3 pr-3">
                          <button
                            type="button"
                            onClick={() => setSelectedAsset(asset)}
                            className="text-left focus:outline-none"
                          >
                            <div className="font-mono text-xs font-semibold text-slate-900">
                              {asset.assetCode}
                            </div>
                            <div className="text-xs text-slate-600">{asset.assetName}</div>
                            <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                              {asset.building} · {asset.hvacZone} · Δ{asset.thermalDriftC}°C ·{' '}
                              {asset.powerAnomalyPct > 0 ? '+' : ''}
                              {asset.powerAnomalyPct}% kW
                            </div>
                          </button>
                        </td>
                        <td className="py-3 px-2 text-right font-mono text-sm font-semibold text-slate-900 tabular-nums">
                          {asset.priorityScore}
                        </td>
                        <td className={`py-3 px-2 text-xs ${severityStyle(asset.severity)}`}>
                          {asset.severity}
                        </td>
                        <td className="py-3 px-2">
                          <select
                            aria-label={`Workflow status for ${asset.assetCode}`}
                            value={asset.status}
                            onChange={(e) =>
                              handleStatusChange(asset, e.target.value as MaintenanceStatus)
                            }
                            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-700 focus:outline-none"
                          >
                            <option value="Open">Open</option>
                            <option value="Acknowledged">Acknowledged</option>
                            <option value="Resolved">Resolved</option>
                          </select>
                        </td>
                        <td className="py-3 pl-2 text-right">
                          <button
                            type="button"
                            onClick={() => handleDiagnose(asset)}
                            disabled={diagLoadingId === asset.id}
                            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                          >
                            <Sparkles className="h-3 w-3 text-blue-700" aria-hidden="true" />
                            {diagLoadingId === asset.id ? 'Analyzing...' : 'Diagnose'}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Inspection & AI Diagnosis Panel */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 xl:col-span-5">
          {!activeAsset ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Select a facility asset to inspect telemetry and generate diagnostics.
            </div>
          ) : (
            <div className="space-y-5">
              <div className="border-b border-slate-100 pb-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono text-xs font-semibold text-blue-700">
                    {activeAsset.assetCode}
                  </span>
                  <span className={`text-xs ${severityStyle(activeAsset.severity)}`}>
                    {activeAsset.severity} · Priority {activeAsset.priorityScore}/100
                  </span>
                </div>
                <h3 className="mt-1 text-base font-semibold text-slate-900">
                  {activeAsset.assetName}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {activeAsset.building} · Zone {activeAsset.hvacZone} · {activeAsset.category}
                </p>
              </div>

              <div className="grid grid-cols-3 divide-x divide-slate-200 rounded-lg border border-slate-200 bg-slate-50 py-3 text-center">
                <div>
                  <p className="text-[11px] text-slate-500">Thermal Drift</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {activeAsset.thermalDriftC > 0 ? '+' : ''}
                    {activeAsset.thermalDriftC}°C
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Power Anomaly</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {activeAsset.powerAnomalyPct > 0 ? '+' : ''}
                    {activeAsset.powerAnomalyPct}%
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Impacted Hrs</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {activeAsset.impactedClassHours24h}h
                  </p>
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-700">Rule-Based Triage Guidance</p>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">
                  {activeAsset.recommendedAction}
                </p>
              </div>

              <div className="border-t border-slate-100 pt-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold text-slate-900">
                    AI Root-Cause Engineering Diagnosis
                  </p>
                  <button
                    type="button"
                    onClick={() => handleDiagnose(activeAsset)}
                    disabled={diagLoadingId === activeAsset.id}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    {diagLoadingId === activeAsset.id ? 'Diagnosing...' : 'Run AI Diagnosis'}
                  </button>
                </div>

                <div className="mt-3" aria-live="polite">
                  {diagLoadingId === activeAsset.id && (
                    <div className="space-y-2.5">
                      <div className="h-4 w-5/6 animate-pulse rounded bg-slate-100" />
                      <div className="h-4 w-2/3 animate-pulse rounded bg-slate-100" />
                      <div className="h-20 w-full animate-pulse rounded bg-slate-100" />
                    </div>
                  )}

                  {diagLoadingId !== activeAsset.id && diagError && (
                    <div
                      role="alert"
                      className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
                    >
                      {diagError}
                    </div>
                  )}

                  {diagLoadingId !== activeAsset.id && !diagError && !activeDiagnosis && (
                    <p className="text-xs leading-relaxed text-slate-500">
                      Click <span className="font-medium text-slate-700">Run AI Diagnosis</span> to
                      generate step-by-step technician inspection actions and estimated downtime.
                    </p>
                  )}

                  {diagLoadingId !== activeAsset.id && activeDiagnosis && (
                    <div className="space-y-3 text-sm">
                      <div>
                        <p className="text-xs font-medium text-slate-500">Root Cause</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-slate-800">
                          {activeDiagnosis.rootCauseSummary}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-slate-500">Risk Assessment</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-slate-700">
                          {activeDiagnosis.riskAssessment}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-slate-500">
                          Technician Checklist (Est. {activeDiagnosis.estimatedDowntimeMinutes} min)
                        </p>
                        <ol className="mt-1 list-decimal space-y-1 pl-4 text-xs text-slate-700">
                          {activeDiagnosis.immediateSteps.map((step, idx) => (
                            <li key={idx}>{step}</li>
                          ))}
                        </ol>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <p className="text-xs font-medium text-slate-700">Preventive Control</p>
                        <p className="mt-0.5 text-xs text-slate-600">
                          {activeDiagnosis.preventiveMeasure}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Log Sensor Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="log-sensor-heading"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 id="log-sensor-heading" className="text-base font-semibold text-slate-900">
                Log Facility Telemetry Reading
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
              >
                {formError}
              </div>
            )}

            <form onSubmit={handleLogReading} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="asset-code" className="block text-xs font-medium text-slate-700">
                    Asset Code
                  </label>
                  <input
                    id="asset-code"
                    required
                    placeholder="e.g. CHLR-SCI-02"
                    value={assetCode}
                    onChange={(e) => setAssetCode(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="asset-cat" className="block text-xs font-medium text-slate-700">
                    System Category
                  </label>
                  <select
                    id="asset-cat"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as MaintenanceCategory)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="asset-name" className="block text-xs font-medium text-slate-700">
                  Asset Name
                </label>
                <input
                  id="asset-name"
                  required
                  placeholder="e.g. Secondary Loop Glycol Pump"
                  value={assetName}
                  onChange={(e) => setAssetName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="asset-bldg" className="block text-xs font-medium text-slate-700">
                    Building
                  </label>
                  <select
                    id="asset-bldg"
                    value={building}
                    onChange={(e) => setBuilding(e.target.value as BuildingName)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  >
                    {BUILDINGS.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="asset-zone" className="block text-xs font-medium text-slate-700">
                    HVAC Zone
                  </label>
                  <input
                    id="asset-zone"
                    required
                    value={hvacZone}
                    onChange={(e) => setHvacZone(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div>
                  <label htmlFor="drift" className="block text-xs font-medium text-slate-700">
                    Drift (°C)
                  </label>
                  <input
                    id="drift"
                    type="number"
                    step="0.1"
                    min={-25}
                    max={25}
                    value={thermalDriftC}
                    onChange={(e) => setThermalDriftC(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="power" className="block text-xs font-medium text-slate-700">
                    Power (%)
                  </label>
                  <input
                    id="power"
                    type="number"
                    min={-50}
                    max={150}
                    value={powerAnomalyPct}
                    onChange={(e) => setPowerAnomalyPct(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="hours" className="block text-xs font-medium text-slate-700">
                    Class Hrs
                  </label>
                  <input
                    id="hours"
                    type="number"
                    min={0}
                    max={24}
                    value={impactedClassHours24h}
                    onChange={(e) => setImpactedClassHours24h(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="crit" className="block text-xs font-medium text-slate-700">
                    Weight (1–5)
                  </label>
                  <input
                    id="crit"
                    type="number"
                    min={1}
                    max={5}
                    value={criticalityWeight}
                    onChange={(e) => setCriticalityWeight(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {submitting ? 'Scoring...' : 'Score & Save Reading'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
