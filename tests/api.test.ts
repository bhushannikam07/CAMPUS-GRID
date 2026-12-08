import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../server.ts';

async function withServer(
  run: (baseUrl: string) => Promise<void>,
) {
  const app = createApp({
    aiHandlers: {
      diagnose: async (asset) => ({
        assetId: asset.id,
        rootCauseSummary: `Test root cause for ${asset.assetCode}`,
        riskAssessment: 'Moderate operational impact.',
        immediateSteps: ['Inspect sensor', 'Verify load', 'Log calibration'],
        preventiveMeasure: 'Enable weekly automated check.',
        estimatedDowntimeMinutes: 30,
      }),
      brief: async (snapshot, focusArea) => ({
        executiveSummary: `Brief for ${focusArea} across ${snapshot.rooms.length} rooms.`,
        topPriorities: [
          {
            area: 'Energy',
            finding: 'Idle zones detected.',
            action: 'Consolidate morning classes.',
            expectedImpact: `${snapshot.lastOptimization.estimatedDailyKwhSaved} kWh/day`,
          },
        ],
        sustainabilityNote: 'Reduces daily HVAC consumption.',
      }),
    },
  });

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
}

test('GET /api/health returns ok and security headers', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('x-powered-by'), null);
    const body = (await res.json()) as { status: string };
    assert.equal(body.status, 'ok');
  });
});

test('POST /api/campus/sessions validates capacity and prevents double-booking', async () => {
  await withServer(async (baseUrl) => {
    // Valid creation in free slot
    const okRes = await fetch(`${baseUrl}/api/campus/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        courseCode: 'CS-499',
        title: 'Capstone Design Review',
        department: 'Computer Science',
        enrolledStudents: 20,
        timeSlot: '08:00-10:00',
        requiredEquipment: ['SmartBoard'],
        assignedRoomId: 'rm-hub-405',
      }),
    });
    assert.equal(okRes.status, 201);

    // Double-booking conflict on same room and slot
    const conflictRes = await fetch(`${baseUrl}/api/campus/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        courseCode: 'CS-500',
        title: 'Conflict Seminar',
        department: 'Computer Science',
        enrolledStudents: 15,
        timeSlot: '08:00-10:00',
        requiredEquipment: ['SmartBoard'],
        assignedRoomId: 'rm-hub-405',
      }),
    });
    assert.equal(conflictRes.status, 409);

    // Capacity exceeded (24-seat room with 100 students)
    const capRes = await fetch(`${baseUrl}/api/campus/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        courseCode: 'CS-501',
        title: 'Oversized Class',
        department: 'Computer Science',
        enrolledStudents: 100,
        timeSlot: '15:00-17:00',
        requiredEquipment: [],
        assignedRoomId: 'rm-hub-405',
      }),
    });
    assert.equal(capRes.status, 400);
  });
});

test('POST /api/campus/optimize applies reassignments and /reset restores baseline', async () => {
  await withServer(async (baseUrl) => {
    const optRes = await fetch(`${baseUrl}/api/campus/optimize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ applyAssignments: true }),
    });
    assert.equal(optRes.status, 200);
    const optBody = (await optRes.json()) as {
      snapshot: { lastOptimization: { assignments: Array<{ changed: boolean }> } };
    };
    const remainingChanges = optBody.snapshot.lastOptimization.assignments.filter(
      (a) => a.changed,
    ).length;
    assert.equal(remainingChanges, 0);

    const resetRes = await fetch(`${baseUrl}/api/campus/reset`, { method: 'POST' });
    assert.equal(resetRes.status, 200);
    const resetBody = (await resetRes.json()) as {
      snapshot: { lastOptimization: { assignments: Array<{ changed: boolean }> } };
    };
    assert.ok(
      resetBody.snapshot.lastOptimization.assignments.some((a) => a.changed),
      'Reset should restore unoptimized baseline with pending recommendations',
    );
  });
});

test('Maintenance creation, status update, and AI routes enforce validation and rate limiting', async () => {
  await withServer(async (baseUrl) => {
    const createRes = await fetch(`${baseUrl}/api/campus/maintenance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assetCode: 'CHLR-09',
        assetName: 'West Chiller Pump',
        building: 'Science Complex',
        hvacZone: 'SCI-Z1',
        category: 'HVAC',
        thermalDriftC: 6.2,
        powerAnomalyPct: 30,
        impactedClassHours24h: 8,
        criticalityWeight: 5,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { asset: { id: string; severity: string } };
    assert.equal(created.asset.severity, 'Critical');

    const patchRes = await fetch(`${baseUrl}/api/campus/maintenance/${created.asset.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Acknowledged' }),
    });
    assert.equal(patchRes.status, 200);

    const diagRes = await fetch(`${baseUrl}/api/ai/diagnose`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetId: created.asset.id }),
    });
    assert.equal(diagRes.status, 200);

    const missingDiag = await fetch(`${baseUrl}/api/ai/diagnose`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetId: 'nonexistent-id' }),
    });
    assert.equal(missingDiag.status, 404);

    // Verify AI rate limiter triggers 429 after 12 requests/minute
    let hit429 = false;
    for (let i = 0; i < 12; i++) {
      const briefRes = await fetch(`${baseUrl}/api/ai/brief`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ focusArea: 'energy' }),
      });
      if (briefRes.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true, 'Expected AI rate limiter to enforce 429 after 12 requests');
  });
});
