import {
  buildHourlyLoadCurve,
  computeMaintenancePriority,
  DEFAULT_OPTIMIZATION_CONFIG,
  optimizeCampusSchedule,
} from '../shared/optimizer.ts';
import { SEED_MAINTENANCE, SEED_ROOMS, SEED_SESSIONS } from '../shared/seedData.ts';
import type {
  CampusStateSnapshot,
  CourseSession,
  MaintenanceAsset,
  MaintenanceStatus,
  OptimizationConfig,
  Room,
} from '../shared/types.ts';

const STORAGE_KEY = 'campusgrid_workspace_v1';

interface PersistedWorkspace {
  rooms: Room[];
  sessions: CourseSession[];
  maintenance: MaintenanceAsset[];
  config: OptimizationConfig;
}

function createSeedWorkspace(): PersistedWorkspace {
  return {
    rooms: structuredClone(SEED_ROOMS),
    sessions: structuredClone(SEED_SESSIONS),
    maintenance: structuredClone(SEED_MAINTENANCE),
    config: { ...DEFAULT_OPTIMIZATION_CONFIG },
  };
}

function readWorkspace(): PersistedWorkspace {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createSeedWorkspace();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createSeedWorkspace();
    const parsed = JSON.parse(raw) as Partial<PersistedWorkspace>;
    if (
      !Array.isArray(parsed.rooms) ||
      !Array.isArray(parsed.sessions) ||
      !Array.isArray(parsed.maintenance) ||
      !parsed.config
    ) {
      return createSeedWorkspace();
    }
    return {
      rooms: parsed.rooms,
      sessions: parsed.sessions,
      maintenance: parsed.maintenance,
      config: { ...DEFAULT_OPTIMIZATION_CONFIG, ...parsed.config },
    };
  } catch {
    return createSeedWorkspace();
  }
}

function writeWorkspace(ws: PersistedWorkspace): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ws));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function hasSavedWorkspace(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return Boolean(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return false;
  }
}

export function buildSnapshotFromWorkspace(ws: PersistedWorkspace): CampusStateSnapshot {
  const lastOptimization = optimizeCampusSchedule(ws.rooms, ws.sessions, ws.config);
  const hourlyLoad = buildHourlyLoadCurve(ws.rooms, ws.sessions, lastOptimization, ws.config);
  return {
    rooms: structuredClone(ws.rooms),
    sessions: structuredClone(ws.sessions),
    maintenance: structuredClone(ws.maintenance).sort(
      (a, b) => b.priorityScore - a.priorityScore,
    ),
    config: { ...ws.config },
    lastOptimization,
    hourlyLoad,
  };
}

export function saveSnapshotToLocal(snapshot: CampusStateSnapshot): void {
  writeWorkspace({
    rooms: snapshot.rooms,
    sessions: snapshot.sessions,
    maintenance: snapshot.maintenance,
    config: snapshot.config,
  });
}

export function loadLocalSnapshot(): CampusStateSnapshot {
  const ws = readWorkspace();
  writeWorkspace(ws);
  return buildSnapshotFromWorkspace(ws);
}

export function addLocalSession(input: Omit<CourseSession, 'id'>): CampusStateSnapshot {
  const ws = readWorkspace();
  const targetRoom = ws.rooms.find((r) => r.id === input.assignedRoomId);
  if (!targetRoom) {
    throw new Error('Selected room does not exist.');
  }
  if (input.enrolledStudents > targetRoom.capacity) {
    throw new Error(
      `Enrolled students (${input.enrolledStudents}) exceed ${targetRoom.name} capacity (${targetRoom.capacity}).`,
    );
  }
  const conflict = ws.sessions.find(
    (s) => s.assignedRoomId === input.assignedRoomId && s.timeSlot === input.timeSlot,
  );
  if (conflict) {
    throw new Error(
      `Room ${targetRoom.name} is already booked during ${input.timeSlot} by ${conflict.courseCode}.`,
    );
  }

  const created: CourseSession = {
    ...input,
    id: `ses-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
  };
  ws.sessions = [...ws.sessions, created];
  writeWorkspace(ws);
  return buildSnapshotFromWorkspace(ws);
}

export function removeLocalSession(sessionId: string): CampusStateSnapshot {
  const ws = readWorkspace();
  ws.sessions = ws.sessions.filter((s) => s.id !== sessionId);
  writeWorkspace(ws);
  return buildSnapshotFromWorkspace(ws);
}

export function optimizeLocalSchedule(options: {
  applyAssignments?: boolean;
  config?: Partial<OptimizationConfig>;
}): CampusStateSnapshot {
  const ws = readWorkspace();
  if (options.config) {
    ws.config = { ...ws.config, ...options.config };
  }
  const result = optimizeCampusSchedule(ws.rooms, ws.sessions, ws.config);
  if (options.applyAssignments) {
    const assignmentMap = new Map(
      result.assignments.map((item) => [item.sessionId, item.recommendedRoomId]),
    );
    ws.sessions = ws.sessions.map((s) => ({
      ...s,
      assignedRoomId: assignmentMap.get(s.id) ?? s.assignedRoomId,
    }));
  }
  writeWorkspace(ws);
  return buildSnapshotFromWorkspace(ws);
}

export function resetLocalBaseline(): CampusStateSnapshot {
  const ws = createSeedWorkspace();
  writeWorkspace(ws);
  return buildSnapshotFromWorkspace(ws);
}

export function addLocalMaintenance(
  input: Omit<
    MaintenanceAsset,
    'id' | 'status' | 'lastReadingAt' | 'priorityScore' | 'severity' | 'recommendedAction'
  >,
): { asset: MaintenanceAsset; snapshot: CampusStateSnapshot } {
  const ws = readWorkspace();
  const scored = computeMaintenancePriority({
    category: input.category,
    thermalDriftC: input.thermalDriftC,
    powerAnomalyPct: input.powerAnomalyPct,
    impactedClassHours24h: input.impactedClassHours24h,
    criticalityWeight: input.criticalityWeight,
  });
  const asset: MaintenanceAsset = {
    ...input,
    id: `mnt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    status: 'Open',
    lastReadingAt: new Date().toISOString(),
    ...scored,
  };
  ws.maintenance = [asset, ...ws.maintenance];
  writeWorkspace(ws);
  return {
    asset,
    snapshot: buildSnapshotFromWorkspace(ws),
  };
}

export function updateLocalMaintenanceStatus(
  id: string,
  status: MaintenanceStatus,
): { asset: MaintenanceAsset; snapshot: CampusStateSnapshot } {
  const ws = readWorkspace();
  const existing = ws.maintenance.find((m) => m.id === id);
  if (!existing) {
    throw new Error('Maintenance asset not found.');
  }
  const updated: MaintenanceAsset = {
    ...existing,
    status,
    lastReadingAt: new Date().toISOString(),
  };
  ws.maintenance = ws.maintenance.map((m) => (m.id === id ? updated : m));
  writeWorkspace(ws);
  return {
    asset: updated,
    snapshot: buildSnapshotFromWorkspace(ws),
  };
}
