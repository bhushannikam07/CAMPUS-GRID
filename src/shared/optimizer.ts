import type {
  CourseSession,
  HourlyLoadPoint,
  MaintenanceCategory,
  MaintenanceSeverity,
  OptimizationConfig,
  OptimizationResult,
  Room,
  SessionAssignment,
  TimeSlot,
} from './types.ts';

export const DEFAULT_OPTIMIZATION_CONFIG: OptimizationConfig = {
  tariffPerKwh: 0.16,
  ecoStandbyReductionFactor: 0.78,
  targetMinUtilizationPct: 65,
  co2KgPerKwh: 0.41,
};

const SLOT_DURATION_HOURS = 2;

export function roundTo(value: number, decimals = 1): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

export function computeMaintenancePriority(input: {
  category: MaintenanceCategory;
  thermalDriftC: number;
  powerAnomalyPct: number;
  impactedClassHours24h: number;
  criticalityWeight: number;
}): {
  priorityScore: number;
  severity: MaintenanceSeverity;
  recommendedAction: string;
} {
  const thermalComponent = Math.min(1, Math.abs(input.thermalDriftC) / 8) * 30;
  const powerComponent = Math.min(1, Math.abs(input.powerAnomalyPct) / 40) * 30;
  const classImpactComponent = Math.min(1, Math.max(0, input.impactedClassHours24h) / 12) * 25;
  const clampedCriticality = Math.min(5, Math.max(1, input.criticalityWeight));
  const criticalityComponent = (clampedCriticality / 5) * 15;

  const rawScore =
    thermalComponent + powerComponent + classImpactComponent + criticalityComponent;
  const priorityScore = Math.max(0, Math.min(100, Math.round(rawScore)));

  let severity: MaintenanceSeverity = 'Nominal';
  if (priorityScore >= 70) {
    severity = 'Critical';
  } else if (priorityScore >= 40) {
    severity = 'Warning';
  }

  let recommendedAction = 'Continue automated telemetry monitoring on standard schedule.';
  if (severity === 'Critical') {
    if (input.category === 'LabSafety') {
      recommendedAction =
        'Dispatch facilities safety engineer immediately and pause wet-lab scheduling until airflow stabilizes.';
    } else if (input.category === 'HVAC') {
      recommendedAction =
        'Inspect damper actuator and chilled-water valve; shift upcoming classes to adjacent HVAC zone.';
    } else if (input.category === 'Electrical') {
      recommendedAction =
        'Isolate feeder branch for thermal scan and balance sub-panel phase load before peak slot.';
    } else {
      recommendedAction =
        'Assign on-call AV technician prior to next lecture block and enable backup projection unit.';
    }
  } else if (severity === 'Warning') {
    recommendedAction =
      'Schedule preventive inspection during off-peak window and monitor drift trend over next 4 hours.';
  }

  return {
    priorityScore,
    severity,
    recommendedAction,
  };
}

function hasRequiredEquipment(room: Room, required: CourseSession['requiredEquipment']): boolean {
  if (required.length === 0) return true;
  const available = new Set(room.equipment);
  return required.every((item) => available.has(item));
}

export function optimizeCampusSchedule(
  rooms: Room[],
  sessions: CourseSession[],
  partialConfig?: Partial<OptimizationConfig>,
): OptimizationResult {
  const config: OptimizationConfig = {
    ...DEFAULT_OPTIMIZATION_CONFIG,
    ...partialConfig,
  };

  if (sessions.length === 0 || rooms.length === 0) {
    return {
      assignments: [],
      baselineSeatUtilizationPct: 0,
      optimizedSeatUtilizationPct: 0,
      baselineActiveZoneSlots: 0,
      optimizedActiveZoneSlots: 0,
      consolidatedZoneSlots: 0,
      estimatedDailyKwhSaved: 0,
      estimatedDailyCostSaved: 0,
      estimatedDailyCo2KgSaved: 0,
      unassignedCount: 0,
      notes: ['No active course sessions or rooms provided for optimization.'],
    };
  }

  const roomMap = new Map<string, Room>(rooms.map((room) => [room.id, room]));

  // Baseline zone-slots and power draw calculation
  const baselineZoneSlots = new Set<string>();
  const zonePowerMap = new Map<string, number>();

  for (const room of rooms) {
    zonePowerMap.set(room.hvacZone, (zonePowerMap.get(room.hvacZone) ?? 0) + room.basePowerKw);
  }

  let baselineUtilizationSum = 0;
  let baselineCount = 0;

  for (const session of sessions) {
    const currentRoom = roomMap.get(session.assignedRoomId);
    if (currentRoom) {
      baselineZoneSlots.add(`${currentRoom.hvacZone}::${session.timeSlot}`);
      const util = Math.min(100, (session.enrolledStudents / currentRoom.capacity) * 100);
      baselineUtilizationSum += util;
      baselineCount += 1;
    }
  }

  // Group sessions by TimeSlot for conflict-free optimization
  const slots: TimeSlot[] = ['08:00-10:00', '10:00-12:00', '13:00-15:00', '15:00-17:00'];
  const assignmentsBySessionId = new Map<string, SessionAssignment>();
  const optimizedZoneSlots = new Set<string>();
  const notes: string[] = [];
  let unassignedCount = 0;

  for (const slot of slots) {
    const slotSessions = sessions
      .filter((s) => s.timeSlot === slot)
      .sort((a, b) => {
        // Prioritize specialized equipment needs first, then larger enrollments
        const equipDelta = b.requiredEquipment.length - a.requiredEquipment.length;
        if (equipDelta !== 0) return equipDelta;
        return b.enrolledStudents - a.enrolledStudents;
      });

    const occupiedRoomIds = new Set<string>();
    const activeZonesInSlot = new Set<string>();

    for (const session of slotSessions) {
      const prevRoom = roomMap.get(session.assignedRoomId) ?? rooms[0];
      const prevUtil = roundTo(
        Math.min(100, (session.enrolledStudents / prevRoom.capacity) * 100),
        1,
      );

      // Candidate rooms that are free in this slot, meet capacity, and match equipment
      const candidates = rooms.filter(
        (room) =>
          !occupiedRoomIds.has(room.id) &&
          room.capacity >= session.enrolledStudents &&
          hasRequiredEquipment(room, session.requiredEquipment),
      );

      let chosenRoom: Room | undefined;
      let reason = '';

      if (candidates.length > 0) {
        candidates.sort((a, b) => {
          const wasteA = (a.capacity - session.enrolledStudents) / a.capacity;
          const wasteB = (b.capacity - session.enrolledStudents) / b.capacity;
          const zonePenaltyA = activeZonesInSlot.has(a.hvacZone) ? 0 : 0.45;
          const zonePenaltyB = activeZonesInSlot.has(b.hvacZone) ? 0 : 0.45;

          const scoreA = wasteA * 0.55 + zonePenaltyA;
          const scoreB = wasteB * 0.55 + zonePenaltyB;
          if (Math.abs(scoreA - scoreB) > 0.0001) {
            return scoreA - scoreB;
          }
          return a.capacity - b.capacity;
        });

        chosenRoom = candidates[0];
      } else {
        // Fallback: find any unoccupied room with largest capacity if strict fit failed
        const fallbackCandidates = rooms
          .filter((room) => !occupiedRoomIds.has(room.id))
          .sort((a, b) => b.capacity - a.capacity);
        chosenRoom = fallbackCandidates[0] ?? prevRoom;
        unassignedCount += 1;
        notes.push(
          `${session.courseCode} (${slot}) exceeded strict room constraints; retained fallback room ${chosenRoom.name}.`,
        );
      }

      occupiedRoomIds.add(chosenRoom.id);
      const zoneAlreadyActive = activeZonesInSlot.has(chosenRoom.hvacZone);
      activeZonesInSlot.add(chosenRoom.hvacZone);
      optimizedZoneSlots.add(`${chosenRoom.hvacZone}::${slot}`);

      const newUtil = roundTo(
        Math.min(100, (session.enrolledStudents / chosenRoom.capacity) * 100),
        1,
      );
      const changed = chosenRoom.id !== prevRoom.id;

      if (changed) {
        const utilGain = roundTo(newUtil - prevUtil, 1);
        const zoneNote = zoneAlreadyActive
          ? `consolidated into active HVAC zone ${chosenRoom.hvacZone}`
          : `right-sized capacity (${chosenRoom.capacity} seats)`;
        reason = `Moved from ${prevRoom.name} (${prevUtil}%) to ${chosenRoom.name} (${newUtil}%, +${Math.max(0, utilGain)}% density) — ${zoneNote}.`;
      } else {
        reason = `Retained ${chosenRoom.name}; already optimal fit (${newUtil}% occupancy) in zone ${chosenRoom.hvacZone}.`;
      }

      assignmentsBySessionId.set(session.id, {
        sessionId: session.id,
        courseCode: session.courseCode,
        title: session.title,
        department: session.department,
        timeSlot: session.timeSlot,
        enrolledStudents: session.enrolledStudents,
        previousRoomId: prevRoom.id,
        previousRoomName: prevRoom.name,
        previousRoomCapacity: prevRoom.capacity,
        recommendedRoomId: chosenRoom.id,
        recommendedRoomName: chosenRoom.name,
        recommendedRoomCapacity: chosenRoom.capacity,
        previousUtilizationPct: prevUtil,
        newUtilizationPct: newUtil,
        changed,
        reason,
      });
    }
  }

  // Preserve original session order
  const assignments: SessionAssignment[] = sessions.map((s) => assignmentsBySessionId.get(s.id)!);

  const baselineSeatUtilizationPct =
    baselineCount > 0 ? roundTo(baselineUtilizationSum / baselineCount, 1) : 0;

  const optimizedSeatUtilizationPct =
    assignments.length > 0
      ? roundTo(
          assignments.reduce((sum, item) => sum + item.newUtilizationPct, 0) / assignments.length,
          1,
        )
      : 0;

  const baselineActiveZoneSlots = baselineZoneSlots.size;
  const optimizedActiveZoneSlots = optimizedZoneSlots.size;
  const consolidatedZoneSlots = Math.max(0, baselineActiveZoneSlots - optimizedActiveZoneSlots);

  // Energy savings from placing idle HVAC zone-slots into Eco-Standby
  let kwhSaved = 0;
  for (const zoneSlot of baselineZoneSlots) {
    if (!optimizedZoneSlots.has(zoneSlot)) {
      const [zone] = zoneSlot.split('::');
      const zoneKw = zonePowerMap.get(zone) ?? 18;
      kwhSaved += zoneKw * SLOT_DURATION_HOURS * config.ecoStandbyReductionFactor;
    }
  }

  // Secondary micro-savings from matching smaller rooms (lighting/plug load delta)
  for (const a of assignments) {
    if (a.changed) {
      const prevRoom = roomMap.get(a.previousRoomId);
      const nextRoom = roomMap.get(a.recommendedRoomId);
      if (prevRoom && nextRoom && prevRoom.basePowerKw > nextRoom.basePowerKw) {
        kwhSaved += (prevRoom.basePowerKw - nextRoom.basePowerKw) * SLOT_DURATION_HOURS * 0.35;
      }
    }
  }

  const estimatedDailyKwhSaved = roundTo(kwhSaved, 1);
  const estimatedDailyCostSaved = roundTo(estimatedDailyKwhSaved * config.tariffPerKwh, 2);
  const estimatedDailyCo2KgSaved = roundTo(estimatedDailyKwhSaved * config.co2KgPerKwh, 1);

  if (consolidatedZoneSlots > 0) {
    notes.unshift(
      `Consolidated ${consolidatedZoneSlots} HVAC zone-slot(s) into Eco-Standby, reducing wasted floor conditioning.`,
    );
  } else {
    notes.unshift(
      'All HVAC zones are operating at minimum active footprint for current time-slot constraints.',
    );
  }

  return {
    assignments,
    baselineSeatUtilizationPct,
    optimizedSeatUtilizationPct,
    baselineActiveZoneSlots,
    optimizedActiveZoneSlots,
    consolidatedZoneSlots,
    estimatedDailyKwhSaved,
    estimatedDailyCostSaved,
    estimatedDailyCo2KgSaved,
    unassignedCount,
    notes,
  };
}

export function buildHourlyLoadCurve(
  rooms: Room[],
  sessions: CourseSession[],
  optimization: OptimizationResult,
  config: OptimizationConfig = DEFAULT_OPTIMIZATION_CONFIG,
): HourlyLoadPoint[] {
  const roomMap = new Map<string, Room>(rooms.map((r) => [r.id, r]));
  const totalSeats = rooms.reduce((sum, r) => sum + r.capacity, 0) || 1;
  const totalBaseKw = rooms.reduce((sum, r) => sum + r.basePowerKw, 0);

  const hourBuckets: Array<{ label: string; slot?: TimeSlot; baseFactor: number }> = [
    { label: '06:00', baseFactor: 0.24 },
    { label: '08:00', slot: '08:00-10:00', baseFactor: 0.35 },
    { label: '10:00', slot: '10:00-12:00', baseFactor: 0.38 },
    { label: '12:00', baseFactor: 0.42 },
    { label: '13:00', slot: '13:00-15:00', baseFactor: 0.38 },
    { label: '15:00', slot: '15:00-17:00', baseFactor: 0.36 },
    { label: '18:00', baseFactor: 0.28 },
    { label: '20:00', baseFactor: 0.20 },
  ];

  const assignmentMap = new Map(optimization.assignments.map((a) => [a.sessionId, a]));

  return hourBuckets.map((bucket) => {
    if (!bucket.slot) {
      const baselineKw = roundTo(totalBaseKw * bucket.baseFactor, 1);
      const optimizedKw = roundTo(baselineKw * 0.9, 1);
      return {
        hour: bucket.label,
        baselineKw,
        optimizedKw,
        occupancyPct: bucket.label === '12:00' ? 32 : 12,
      };
    }

    const slotSessions = sessions.filter((s) => s.timeSlot === bucket.slot);
    const activeBaselineZones = new Set<string>();
    const activeOptimizedZones = new Set<string>();
    let studentsInSlot = 0;

    for (const s of slotSessions) {
      studentsInSlot += s.enrolledStudents;
      const baseRoom = roomMap.get(s.assignedRoomId);
      if (baseRoom) activeBaselineZones.add(baseRoom.hvacZone);

      const optAssign = assignmentMap.get(s.id);
      const optRoom = optAssign ? roomMap.get(optAssign.recommendedRoomId) : baseRoom;
      if (optRoom) activeOptimizedZones.add(optRoom.hvacZone);
    }

    let baselineZoneKw = 0;
    let optimizedZoneKw = 0;

    for (const room of rooms) {
      const baseActive = activeBaselineZones.has(room.hvacZone);
      const optActive = activeOptimizedZones.has(room.hvacZone);
      baselineZoneKw += baseActive
        ? room.basePowerKw
        : room.basePowerKw * (1 - config.ecoStandbyReductionFactor);
      optimizedZoneKw += optActive
        ? room.basePowerKw
        : room.basePowerKw * (1 - config.ecoStandbyReductionFactor);
    }

    return {
      hour: bucket.label,
      baselineKw: roundTo(baselineZoneKw, 1),
      optimizedKw: roundTo(optimizedZoneKw, 1),
      occupancyPct: roundTo(Math.min(100, (studentsInSlot / totalSeats) * 100), 1),
    };
  });
}
