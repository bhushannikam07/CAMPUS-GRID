import { useMemo, useState, type FormEvent } from 'react';
import { Check, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';
import {
  createCourseSession,
  deleteCourseSession,
  resetCampusBaseline,
  runCampusOptimization,
} from '../api/client.ts';
import type {
  CampusStateSnapshot,
  EquipmentType,
  TimeSlot,
} from '../shared/types.ts';

interface OptimizerViewProps {
  snapshot: CampusStateSnapshot;
  onSnapshotChange: (next: CampusStateSnapshot) => void;
  onStatusMessage: (msg: string) => void;
}

const EQUIPMENT_OPTIONS: EquipmentType[] = [
  'Projector',
  'SmartBoard',
  'WetLab',
  'ComputeCluster',
  'LectureCapture',
];

const TIME_SLOTS: TimeSlot[] = [
  '08:00-10:00',
  '10:00-12:00',
  '13:00-15:00',
  '15:00-17:00',
];

export function OptimizerView({
  snapshot,
  onSnapshotChange,
  onStatusMessage,
}: OptimizerViewProps) {
  const [search, setSearch] = useState('');
  const [slotFilter, setSlotFilter] = useState<'ALL' | TimeSlot>('ALL');
  const [changedOnly, setChangedOnly] = useState(false);

  const [tariff, setTariff] = useState(snapshot.config.tariffPerKwh);
  const [ecoFactor, setEcoFactor] = useState(
    Math.round(snapshot.config.ecoStandbyReductionFactor * 100),
  );
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [courseCode, setCourseCode] = useState('');
  const [title, setTitle] = useState('');
  const [department, setDepartment] = useState('Computer Science');
  const [enrolledStudents, setEnrolledStudents] = useState(30);
  const [timeSlot, setTimeSlot] = useState<TimeSlot>('08:00-10:00');
  const [assignedRoomId, setAssignedRoomId] = useState(snapshot.rooms[0]?.id ?? '');
  const [requiredEquipment, setRequiredEquipment] = useState<EquipmentType[]>(['Projector']);

  const { lastOptimization, rooms } = snapshot;

  const filteredAssignments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lastOptimization.assignments.filter((item) => {
      if (slotFilter !== 'ALL' && item.timeSlot !== slotFilter) return false;
      if (changedOnly && !item.changed) return false;
      if (!q) return true;
      return (
        item.courseCode.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.previousRoomName.toLowerCase().includes(q) ||
        item.recommendedRoomName.toLowerCase().includes(q)
      );
    });
  }, [lastOptimization.assignments, search, slotFilter, changedOnly]);

  const changedCount = lastOptimization.assignments.filter((a) => a.changed).length;

  async function handleRecalculate(applyAssignments: boolean) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await runCampusOptimization({
        applyAssignments,
        config: {
          tariffPerKwh: tariff,
          ecoStandbyReductionFactor: ecoFactor / 100,
        },
      });
      onSnapshotChange(res.snapshot);
      onStatusMessage(
        applyAssignments
          ? `Applied ${changedCount} optimized room reassignments.`
          : 'Recalculated schedule optimization metrics.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Optimization failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReset() {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await resetCampusBaseline();
      onSnapshotChange(res.snapshot);
      setTariff(res.snapshot.config.tariffPerKwh);
      setEcoFactor(Math.round(res.snapshot.config.ecoStandbyReductionFactor * 100));
      onStatusMessage('Restored baseline campus schedule.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reset baseline.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteSession(id: string, code: string) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await deleteCourseSession(id);
      onSnapshotChange(res.snapshot);
      onStatusMessage(`Removed course session ${code}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to remove session.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddSession(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await createCourseSession({
        courseCode,
        title,
        department,
        enrolledStudents,
        timeSlot,
        requiredEquipment,
        assignedRoomId,
      });
      onSnapshotChange(res.snapshot);
      setModalOpen(false);
      setCourseCode('');
      setTitle('');
      onStatusMessage(`Scheduled ${courseCode} and recomputed optimal room fit.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not add session.');
    } finally {
      setBusy(false);
    }
  }

  function toggleEquipment(item: EquipmentType) {
    setRequiredEquipment((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item],
    );
  }

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div
          role="alert"
          className="flex items-center justify-between gap-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="Dismiss error"
            className="rounded p-1 hover:bg-red-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Scenario Parameters & Actions */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Space &amp; Thermal Consolidation Engine
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Right-sizes classroom capacity and consolidates active sessions into shared HVAC
              zones
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Session
            </button>
            <button
              type="button"
              onClick={handleReset}
              disabled={busy}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset Baseline
            </button>
            <button
              type="button"
              onClick={() => handleRecalculate(true)}
              disabled={busy || changedCount === 0}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Apply {changedCount} Reassignments
            </button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-3">
          <div>
            <label htmlFor="tariff-input" className="block text-xs font-medium text-slate-700">
              Electricity Tariff ($/kWh):{' '}
              <span className="font-mono text-slate-900 tabular-nums">${tariff.toFixed(2)}</span>
            </label>
            <input
              id="tariff-input"
              type="range"
              min="0.08"
              max="0.45"
              step="0.01"
              value={tariff}
              onChange={(e) => setTariff(Number(e.target.value))}
              onMouseUp={() => handleRecalculate(false)}
              onKeyUp={() => handleRecalculate(false)}
              className="mt-2 w-full accent-blue-700"
            />
          </div>

          <div>
            <label htmlFor="eco-input" className="block text-xs font-medium text-slate-700">
              Eco-Standby HVAC Reduction:{' '}
              <span className="font-mono text-slate-900 tabular-nums">{ecoFactor}%</span>
            </label>
            <input
              id="eco-input"
              type="range"
              min="40"
              max="90"
              step="2"
              value={ecoFactor}
              onChange={(e) => setEcoFactor(Number(e.target.value))}
              onMouseUp={() => handleRecalculate(false)}
              onKeyUp={() => handleRecalculate(false)}
              className="mt-2 w-full accent-blue-700"
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
            <div>
              <p className="text-xs font-medium text-slate-500">Projected Optimization Gain</p>
              <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                {lastOptimization.estimatedDailyKwhSaved.toFixed(1)} kWh · $
                {lastOptimization.estimatedDailyCostSaved.toFixed(2)}/day
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleRecalculate(false)}
              disabled={busy}
              className="whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Recalculate
            </button>
          </div>
        </div>
      </section>

      {/* Reassignment Recommendations Table */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="relative w-full max-w-xs">
            <Search
              className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter course or room..."
              aria-label="Filter course or room"
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              className="flex items-center gap-1 rounded-lg bg-slate-100 p-1"
              role="group"
              aria-label="Filter by time slot"
            >
              <button
                type="button"
                onClick={() => setSlotFilter('ALL')}
                className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  slotFilter === 'ALL'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Slots
              </button>
              {TIME_SLOTS.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  onClick={() => setSlotFilter(slot)}
                  className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 font-mono text-xs font-medium transition-colors ${
                    slotFilter === slot
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {slot}
                </button>
              ))}
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={changedOnly}
                onChange={(e) => setChangedOnly(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-blue-700"
              />
              Changes only ({changedCount})
            </label>
          </div>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-3 pr-3">Course</th>
                <th className="py-3 px-3">Slot</th>
                <th className="py-3 px-3 text-right">Enrolled</th>
                <th className="py-3 px-3">Current Room</th>
                <th className="py-3 px-3">Recommended Room</th>
                <th className="py-3 px-3 text-right">Density Delta</th>
                <th className="py-3 px-3">Decision Rationale</th>
                <th className="py-3 pl-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAssignments.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                    No matching sessions found. Adjust filters or add a new course session.
                  </td>
                </tr>
              ) : (
                filteredAssignments.map((row) => (
                  <tr key={row.sessionId} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-3">
                      <div className="font-mono text-xs font-semibold text-slate-900">
                        {row.courseCode}
                      </div>
                      <div className="text-xs text-slate-600">{row.title}</div>
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-slate-700 whitespace-nowrap tabular-nums">
                      {row.timeSlot}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-xs text-slate-900 tabular-nums">
                      {row.enrolledStudents}
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-600">
                      <div>{row.previousRoomName}</div>
                      <div className="font-mono text-slate-500 tabular-nums">
                        {row.previousUtilizationPct.toFixed(1)}% of {row.previousRoomCapacity}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-xs">
                      <div
                        className={`font-medium ${
                          row.changed ? 'text-blue-700' : 'text-slate-700'
                        }`}
                      >
                        {row.recommendedRoomName}
                      </div>
                      <div className="font-mono text-slate-500 tabular-nums">
                        {row.newUtilizationPct.toFixed(1)}% of {row.recommendedRoomCapacity}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                      {row.changed ? (
                        <span className="font-semibold text-emerald-700">
                          +
                          {Math.max(
                            0,
                            row.newUtilizationPct - row.previousUtilizationPct,
                          ).toFixed(1)}
                          %
                        </span>
                      ) : (
                        <span className="text-slate-400">Optimal</span>
                      )}
                    </td>
                    <td className="max-w-xs py-3 px-3 text-xs leading-relaxed text-slate-600">
                      {row.reason}
                    </td>
                    <td className="py-3 pl-2 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteSession(row.sessionId, row.courseCode)}
                        aria-label={`Remove ${row.courseCode}`}
                        className="rounded p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Add Session Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-session-heading"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 id="add-session-heading" className="text-base font-semibold text-slate-900">
                Schedule Course Session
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

            <form onSubmit={handleAddSession} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="course-code" className="block text-xs font-medium text-slate-700">
                    Course Code
                  </label>
                  <input
                    id="course-code"
                    required
                    minLength={2}
                    maxLength={20}
                    placeholder="e.g. CS-420"
                    value={courseCode}
                    onChange={(e) => setCourseCode(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="department" className="block text-xs font-medium text-slate-700">
                    Department
                  </label>
                  <input
                    id="department"
                    required
                    minLength={2}
                    maxLength={50}
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="course-title" className="block text-xs font-medium text-slate-700">
                  Course Title
                </label>
                <input
                  id="course-title"
                  required
                  minLength={3}
                  maxLength={80}
                  placeholder="e.g. Autonomous Systems Lab"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="enrolled" className="block text-xs font-medium text-slate-700">
                    Enrolled Students (5–300)
                  </label>
                  <input
                    id="enrolled"
                    type="number"
                    min={5}
                    max={300}
                    required
                    value={enrolledStudents}
                    onChange={(e) => setEnrolledStudents(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="slot" className="block text-xs font-medium text-slate-700">
                    Time Slot
                  </label>
                  <select
                    id="slot"
                    value={timeSlot}
                    onChange={(e) => setTimeSlot(e.target.value as TimeSlot)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  >
                    {TIME_SLOTS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="initial-room" className="block text-xs font-medium text-slate-700">
                  Initial Assigned Room
                </label>
                <select
                  id="initial-room"
                  value={assignedRoomId}
                  onChange={(e) => setAssignedRoomId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                >
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} (Cap {r.capacity} · {r.hvacZone})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700">
                  Required Equipment
                </span>
                <div className="mt-2 flex flex-wrap gap-2">
                  {EQUIPMENT_OPTIONS.map((eq) => {
                    const active = requiredEquipment.includes(eq);
                    return (
                      <button
                        key={eq}
                        type="button"
                        onClick={() => toggleEquipment(eq)}
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                          active
                            ? 'border-blue-700 bg-blue-50 text-blue-800'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {eq}
                      </button>
                    );
                  })}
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
                  disabled={busy}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {busy ? 'Saving...' : 'Schedule Session'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
