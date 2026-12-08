import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildHourlyLoadCurve,
  computeMaintenancePriority,
  optimizeCampusSchedule,
} from '../src/shared/optimizer.ts';
import { SEED_ROOMS, SEED_SESSIONS } from '../src/shared/seedData.ts';
import {
  CreateMaintenanceSchema,
  CreateSessionSchema,
  sanitizeText,
} from '../src/shared/validation.ts';

test('optimizeCampusSchedule improves seat utilization and consolidates HVAC zones', () => {
  const result = optimizeCampusSchedule(SEED_ROOMS, SEED_SESSIONS);

  assert.equal(result.assignments.length, SEED_SESSIONS.length);
  assert.ok(
    result.optimizedSeatUtilizationPct > result.baselineSeatUtilizationPct,
    `Expected optimized utilization (${result.optimizedSeatUtilizationPct}) > baseline (${result.baselineSeatUtilizationPct})`,
  );
  assert.ok(result.consolidatedZoneSlots >= 1, 'Expected at least 1 HVAC zone-slot consolidated');
  assert.ok(result.estimatedDailyKwhSaved > 0, 'Expected positive daily kWh savings');
  assert.ok(result.estimatedDailyCostSaved > 0, 'Expected positive daily cost savings');
  assert.ok(result.estimatedDailyCo2KgSaved > 0, 'Expected positive daily CO2 savings');
});

test('optimizeCampusSchedule enforces zero double-bookings and equipment constraints', () => {
  const result = optimizeCampusSchedule(SEED_ROOMS, SEED_SESSIONS);
  const seenRoomSlots = new Set<string>();
  const roomMap = new Map(SEED_ROOMS.map((r) => [r.id, r]));
  const sessionMap = new Map(SEED_SESSIONS.map((s) => [s.id, s]));

  for (const assignment of result.assignments) {
    const key = `${assignment.recommendedRoomId}::${assignment.timeSlot}`;
    assert.equal(
      seenRoomSlots.has(key),
      false,
      `Double-booking detected for room-slot ${key}`,
    );
    seenRoomSlots.add(key);

    const room = roomMap.get(assignment.recommendedRoomId)!;
    const session = sessionMap.get(assignment.sessionId)!;
    assert.ok(
      room.capacity >= session.enrolledStudents,
      `Room ${room.name} capacity (${room.capacity}) below enrollment (${session.enrolledStudents})`,
    );
    for (const eq of session.requiredEquipment) {
      assert.ok(
        room.equipment.includes(eq),
        `Room ${room.name} missing required equipment ${eq}`,
      );
    }
  }
});

test('optimizeCampusSchedule handles empty inputs safely', () => {
  const result = optimizeCampusSchedule([], []);
  assert.equal(result.assignments.length, 0);
  assert.equal(result.estimatedDailyKwhSaved, 0);
  assert.equal(result.baselineSeatUtilizationPct, 0);
});

test('computeMaintenancePriority clamps score and classifies severities accurately', () => {
  const critical = computeMaintenancePriority({
    category: 'LabSafety',
    thermalDriftC: 8,
    powerAnomalyPct: 40,
    impactedClassHours24h: 12,
    criticalityWeight: 5,
  });
  assert.equal(critical.priorityScore, 100);
  assert.equal(critical.severity, 'Critical');
  assert.ok(critical.recommendedAction.includes('safety engineer'));

  const nominal = computeMaintenancePriority({
    category: 'AVSystems',
    thermalDriftC: 0.2,
    powerAnomalyPct: 1,
    impactedClassHours24h: 0,
    criticalityWeight: 1,
  });
  assert.ok(nominal.priorityScore < 40);
  assert.equal(nominal.severity, 'Nominal');

  const clampedOverflow = computeMaintenancePriority({
    category: 'HVAC',
    thermalDriftC: 25,
    powerAnomalyPct: 120,
    impactedClassHours24h: 24,
    criticalityWeight: 10,
  });
  assert.equal(clampedOverflow.priorityScore, 100);
});

test('buildHourlyLoadCurve generates 8 hourly buckets with optimized <= baseline', () => {
  const opt = optimizeCampusSchedule(SEED_ROOMS, SEED_SESSIONS);
  const curve = buildHourlyLoadCurve(SEED_ROOMS, SEED_SESSIONS, opt);
  assert.equal(curve.length, 8);
  for (const point of curve) {
    assert.ok(
      point.optimizedKw <= point.baselineKw,
      `Expected optimizedKw (${point.optimizedKw}) <= baselineKw (${point.baselineKw}) at ${point.hour}`,
    );
  }
});

test('validation schemas sanitize text and reject invalid bounds', () => {
  assert.equal(sanitizeText('  CS-101\u0000\n  Lab  '), 'CS-101 Lab');

  const badSession = CreateSessionSchema.safeParse({
    courseCode: 'X',
    title: 'Ok',
    department: 'CS',
    enrolledStudents: 2,
    timeSlot: '08:00-10:00',
    requiredEquipment: [],
    assignedRoomId: 'rm-eng-101',
  });
  assert.equal(badSession.success, false);

  const badMaint = CreateMaintenanceSchema.safeParse({
    assetCode: 'AHU-01',
    assetName: 'Main Unit',
    building: 'Science Complex',
    hvacZone: 'SCI-Z1',
    category: 'HVAC',
    thermalDriftC: 99,
    powerAnomalyPct: 10,
    impactedClassHours24h: 4,
    criticalityWeight: 3,
  });
  assert.equal(badMaint.success, false);
});
