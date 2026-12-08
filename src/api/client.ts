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
    throw new Error(payload.error || `Request failed with status ${res.status}`);
  }
  return payload;
}

export function fetchCampusState(): Promise<CampusStateSnapshot> {
  return requestJson<CampusStateSnapshot>('/api/campus/state');
}

export function createCourseSession(input: {
  courseCode: string;
  title: string;
  department: string;
  enrolledStudents: number;
  timeSlot: TimeSlot;
  requiredEquipment: EquipmentType[];
  assignedRoomId: string;
}): Promise<{ snapshot: CampusStateSnapshot }> {
  return requestJson<{ snapshot: CampusStateSnapshot }>('/api/campus/sessions', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function deleteCourseSession(sessionId: string): Promise<{ snapshot: CampusStateSnapshot }> {
  return requestJson<{ snapshot: CampusStateSnapshot }>(
    `/api/campus/sessions/${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' },
  );
}

export function runCampusOptimization(options: {
  applyAssignments?: boolean;
  config?: Partial<OptimizationConfig>;
}): Promise<{ snapshot: CampusStateSnapshot }> {
  return requestJson<{ snapshot: CampusStateSnapshot }>('/api/campus/optimize', {
    method: 'POST',
    body: JSON.stringify(options),
  });
}

export function resetCampusBaseline(): Promise<{ snapshot: CampusStateSnapshot }> {
  return requestJson<{ snapshot: CampusStateSnapshot }>('/api/campus/reset', {
    method: 'POST',
  });
}

export function createMaintenanceReading(input: {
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
  return requestJson<{ asset: MaintenanceAsset; snapshot: CampusStateSnapshot }>(
    '/api/campus/maintenance',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function updateMaintenanceTicketStatus(
  id: string,
  status: MaintenanceStatus,
): Promise<{ asset: MaintenanceAsset; snapshot: CampusStateSnapshot }> {
  return requestJson<{ asset: MaintenanceAsset; snapshot: CampusStateSnapshot }>(
    `/api/campus/maintenance/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    },
  );
}

export function requestAiDiagnosis(assetId: string): Promise<{ diagnosis: AiDiagnosisResponse }> {
  return requestJson<{ diagnosis: AiDiagnosisResponse }>('/api/ai/diagnose', {
    method: 'POST',
    body: JSON.stringify({ assetId }),
  });
}

export function requestAiBrief(
  focusArea: 'overall' | 'energy' | 'utilization' | 'maintenance',
): Promise<{ brief: AiBriefResponse }> {
  return requestJson<{ brief: AiBriefResponse }>('/api/ai/brief', {
    method: 'POST',
    body: JSON.stringify({ focusArea }),
  });
}
