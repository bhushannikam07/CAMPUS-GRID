import {
  buildHourlyLoadCurve,
  computeMaintenancePriority,
  DEFAULT_OPTIMIZATION_CONFIG,
  optimizeCampusSchedule,
} from '../src/shared/optimizer.ts';
import { SEED_MAINTENANCE, SEED_ROOMS, SEED_SESSIONS } from '../src/shared/seedData.ts';
import type {
  CampusStateSnapshot,
  CourseSession,
  MaintenanceAsset,
  MaintenanceStatus,
  OptimizationConfig,
  Room,
} from '../src/shared/types.ts';

export interface CampusStore {
  getSnapshot: () => CampusStateSnapshot;
  addSession: (input: Omit<CourseSession, 'id'>) => CourseSession;
  removeSession: (sessionId: string) => boolean;
  runOptimization: (options: {
    applyAssignments?: boolean;
    config?: Partial<OptimizationConfig>;
  }) => CampusStateSnapshot;
  addMaintenanceAsset: (
    input: Omit<
      MaintenanceAsset,
      'id' | 'status' | 'lastReadingAt' | 'priorityScore' | 'severity' | 'recommendedAction'
    >,
  ) => MaintenanceAsset;
  updateMaintenanceStatus: (id: string, status: MaintenanceStatus) => MaintenanceAsset | null;
  getMaintenanceAssetById: (id: string) => MaintenanceAsset | undefined;
  reset: () => CampusStateSnapshot;
}

export function createCampusStore(): CampusStore {
  let rooms: Room[] = structuredClone(SEED_ROOMS);
  let sessions: CourseSession[] = structuredClone(SEED_SESSIONS);
  let maintenance: MaintenanceAsset[] = structuredClone(SEED_MAINTENANCE);
  let config: OptimizationConfig = { ...DEFAULT_OPTIMIZATION_CONFIG };

  function buildSnapshot(): CampusStateSnapshot {
    const lastOptimization = optimizeCampusSchedule(rooms, sessions, config);
    const hourlyLoad = buildHourlyLoadCurve(rooms, sessions, lastOptimization, config);
    return {
      rooms: structuredClone(rooms),
      sessions: structuredClone(sessions),
      maintenance: structuredClone(maintenance).sort((a, b) => b.priorityScore - a.priorityScore),
      config: { ...config },
      lastOptimization,
      hourlyLoad,
    };
  }

  return {
    getSnapshot() {
      return buildSnapshot();
    },

    addSession(input) {
      const targetRoom = rooms.find((r) => r.id === input.assignedRoomId);
      if (!targetRoom) {
        const err = new Error('Selected room does not exist.');
        (err as Error & { statusCode?: number }).statusCode = 400;
        throw err;
      }

      if (input.enrolledStudents > targetRoom.capacity) {
        const err = new Error(
          `Enrolled students (${input.enrolledStudents}) exceed ${targetRoom.name} capacity (${targetRoom.capacity}).`,
        );
        (err as Error & { statusCode?: number }).statusCode = 400;
        throw err;
      }

      const conflict = sessions.find(
        (s) => s.assignedRoomId === input.assignedRoomId && s.timeSlot === input.timeSlot,
      );
      if (conflict) {
        const err = new Error(
          `Room ${targetRoom.name} is already booked during ${input.timeSlot} by ${conflict.courseCode}.`,
        );
        (err as Error & { statusCode?: number }).statusCode = 409;
        throw err;
      }

      const created: CourseSession = {
        ...input,
        id: `ses-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      };
      sessions = [...sessions, created];
      return structuredClone(created);
    },

    removeSession(sessionId) {
      const before = sessions.length;
      sessions = sessions.filter((s) => s.id !== sessionId);
      return sessions.length < before;
    },

    runOptimization({ applyAssignments = false, config: nextConfig }) {
      if (nextConfig) {
        config = { ...config, ...nextConfig };
      }

      const result = optimizeCampusSchedule(rooms, sessions, config);
      if (applyAssignments) {
        const assignmentMap = new Map(
          result.assignments.map((item) => [item.sessionId, item.recommendedRoomId]),
        );
        sessions = sessions.map((s) => ({
          ...s,
          assignedRoomId: assignmentMap.get(s.id) ?? s.assignedRoomId,
        }));
      }

      return buildSnapshot();
    },

    addMaintenanceAsset(input) {
      const scored = computeMaintenancePriority({
        category: input.category,
        thermalDriftC: input.thermalDriftC,
        powerAnomalyPct: input.powerAnomalyPct,
        impactedClassHours24h: input.impactedClassHours24h,
        criticalityWeight: input.criticalityWeight,
      });

      const created: MaintenanceAsset = {
        ...input,
        id: `mnt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        status: 'Open',
        lastReadingAt: new Date().toISOString(),
        ...scored,
      };
      maintenance = [created, ...maintenance];
      return structuredClone(created);
    },

    updateMaintenanceStatus(id, status) {
      const idx = maintenance.findIndex((m) => m.id === id);
      if (idx === -1) return null;
      const updated: MaintenanceAsset = {
        ...maintenance[idx],
        status,
        lastReadingAt: new Date().toISOString(),
      };
      maintenance = maintenance.map((m) => (m.id === id ? updated : m));
      return structuredClone(updated);
    },

    getMaintenanceAssetById(id) {
      const found = maintenance.find((m) => m.id === id);
      return found ? structuredClone(found) : undefined;
    },

    reset() {
      rooms = structuredClone(SEED_ROOMS);
      sessions = structuredClone(SEED_SESSIONS);
      maintenance = structuredClone(SEED_MAINTENANCE);
      config = { ...DEFAULT_OPTIMIZATION_CONFIG };
      return buildSnapshot();
    },
  };
}
