import type {
  AiBriefResponse,
  AiDiagnosisResponse,
  BuildingName,
  CampusStateSnapshot,
  EquipmentType,
  MaintenanceAsset,
  MaintenanceCategory,
  MaintenanceStatus,
  OptimizationConfig,
  TimeSlot,
} from '../shared/types.ts';
import {
  addLocalMaintenance,
  addLocalSession,
  hasSavedWorkspace,
  loadLocalSnapshot,
  optimizeLocalSchedule,
  removeLocalSession,
  resetLocalBaseline,
  saveSnapshotToLocal,
  updateLocalMaintenanceStatus,
} from '../state/localCampusStore.ts';

class HttpStatusError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  const payload = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new HttpStatusError(
      res.status,
      payload.error || `Request failed with status ${res.status}`,
    );
  }
  return payload;
}

async function syncOptionalEndpoint<T>(url: string, init: RequestInit): Promise<T | null> {
  try {
    return await requestJson<T>(url, init);
  } catch (err) {
    // Re-throw genuine 4xx validation/conflict errors (except 404 on static-only hosts)
    if (err instanceof HttpStatusError && err.status !== 404) {
      throw err;
    }
    return null;
  }
}

export async function fetchCampusState(): Promise<CampusStateSnapshot> {
  if (hasSavedWorkspace()) {
    return loadLocalSnapshot();
  }
  try {
    const serverSnapshot = await requestJson<CampusStateSnapshot>('/api/campus/state');
    saveSnapshotToLocal(serverSnapshot);
    return serverSnapshot;
  } catch {
    return loadLocalSnapshot();
  }
}

export async function createCourseSession(input: {
  courseCode: string;
  title: string;
  department: string;
  enrolledStudents: number;
  timeSlot: TimeSlot;
  requiredEquipment: EquipmentType[];
  assignedRoomId: string;
}): Promise<{ snapshot: CampusStateSnapshot }> {
  const nextSnapshot = addLocalSession(input);
  await syncOptionalEndpoint('/api/campus/sessions', {
    method: 'POST',
    body: JSON.stringify(input),
  }).catch(() => null);
  return { snapshot: nextSnapshot };
}

export async function deleteCourseSession(
  sessionId: string,
): Promise<{ snapshot: CampusStateSnapshot }> {
  const nextSnapshot = removeLocalSession(sessionId);
  await syncOptionalEndpoint(`/api/campus/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  }).catch(() => null);
  return { snapshot: nextSnapshot };
}

export async function runCampusOptimization(options: {
  applyAssignments?: boolean;
  config?: Partial<OptimizationConfig>;
}): Promise<{ snapshot: CampusStateSnapshot }> {
  const nextSnapshot = optimizeLocalSchedule(options);
  await syncOptionalEndpoint('/api/campus/optimize', {
    method: 'POST',
    body: JSON.stringify(options),
  }).catch(() => null);
  return { snapshot: nextSnapshot };
}

export async function resetCampusBaseline(): Promise<{ snapshot: CampusStateSnapshot }> {
  const nextSnapshot = resetLocalBaseline();
  await syncOptionalEndpoint('/api/campus/reset', {
    method: 'POST',
  }).catch(() => null);
  return { snapshot: nextSnapshot };
}

export async function createMaintenanceReading(input: {
  assetCode: string;
  assetName: string;
  building: BuildingName;
  hvacZone: string;
  category: MaintenanceCategory;
  thermalDriftC: number;
  powerAnomalyPct: number;
  impactedClassHours24h: number;
  criticalityWeight: number;
}): Promise<{ asset: MaintenanceAsset; snapshot: CampusStateSnapshot }> {
  const localResult = addLocalMaintenance(input);
  await syncOptionalEndpoint('/api/campus/maintenance', {
    method: 'POST',
    body: JSON.stringify(input),
  }).catch(() => null);
  return localResult;
}

export async function updateMaintenanceTicketStatus(
  id: string,
  status: MaintenanceStatus,
): Promise<{ asset: MaintenanceAsset; snapshot: CampusStateSnapshot }> {
  const localResult = updateLocalMaintenanceStatus(id, status);
  await syncOptionalEndpoint(`/api/campus/maintenance/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  }).catch(() => null);
  return localResult;
}

export function requestAiDiagnosis(
  assetId: string,
  asset?: MaintenanceAsset,
): Promise<{ diagnosis: AiDiagnosisResponse }> {
  return requestJson<{ diagnosis: AiDiagnosisResponse }>('/api/ai/diagnose', {
    method: 'POST',
    body: JSON.stringify({ assetId, asset }),
  });
}

export function requestAiBrief(
  focusArea: 'overall' | 'energy' | 'utilization' | 'maintenance',
  snapshot?: CampusStateSnapshot,
): Promise<{ brief: AiBriefResponse }> {
  const contextSummary = snapshot
    ? {
        totalRooms: snapshot.rooms.length,
        totalSessions: snapshot.sessions.length,
        baselineSeatUtilizationPct: snapshot.lastOptimization.baselineSeatUtilizationPct,
        optimizedSeatUtilizationPct: snapshot.lastOptimization.optimizedSeatUtilizationPct,
        consolidatedZoneSlots: snapshot.lastOptimization.consolidatedZoneSlots,
        estimatedDailyKwhSaved: snapshot.lastOptimization.estimatedDailyKwhSaved,
        estimatedDailyCostSaved: snapshot.lastOptimization.estimatedDailyCostSaved,
        estimatedDailyCo2KgSaved: snapshot.lastOptimization.estimatedDailyCo2KgSaved,
        openCriticalAssets: snapshot.maintenance
          .filter((m) => m.status !== 'Resolved' && m.severity === 'Critical')
          .slice(0, 10)
          .map((m) => ({
            assetCode: m.assetCode,
            assetName: m.assetName,
            priorityScore: m.priorityScore,
            thermalDriftC: m.thermalDriftC,
            powerAnomalyPct: m.powerAnomalyPct,
          })),
        warningAssetCount: snapshot.maintenance.filter(
          (m) => m.status !== 'Resolved' && m.severity === 'Warning',
        ).length,
        reassignmentsCount: snapshot.lastOptimization.assignments.filter((a) => a.changed).length,
      }
    : undefined;

  return requestJson<{ brief: AiBriefResponse }>('/api/ai/brief', {
    method: 'POST',
    body: JSON.stringify({ focusArea, contextSummary }),
  });
}
